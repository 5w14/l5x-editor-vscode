import * as vscode from "vscode";
import { parseRungInstructions } from "../bridge/rungInstructions";
import { PlcL5xDocument } from "../documents/l5xCustomDocument";
import type { L5xDocumentStore } from "../documents/l5xDocumentStore";
import type { RoutineNode } from "../documents/l5xSerializer";
import { VirtualLadderDocumentProvider, plcLadderScheme } from "../documents/virtualDocuments";
import { setCurrentLadderInstruction } from "../editors/plcWebview";
import type { RuntimeBreakpoint, RuntimeStepMode } from "../runtime/debugProtocol";
import type { RuntimeEvent } from "../runtime/runtimeEventMapper";
import { instructionIdFromLadderSourceUri, type RuntimeManager } from "../runtime/runtimeManager";
import { createVirtualLadderRoutineSource } from "./virtualLadderSources";

export class PlcDebugConfigurationProvider implements vscode.DebugConfigurationProvider {
  resolveDebugConfiguration(
    _folder: vscode.WorkspaceFolder | undefined,
    config: vscode.DebugConfiguration,
    _token?: vscode.CancellationToken,
  ): vscode.ProviderResult<vscode.DebugConfiguration> {
    config.type ??= "plc-runtime";
    config.request ??= "launch";
    config.name ??= "PLC Runtime";
    config.runtimeMode ??= config.request === "attach" ? "externalJsonRpc" : "embeddedWorker";
    return config;
  }
}

export class PlcDebugAdapterDescriptorFactory implements vscode.DebugAdapterDescriptorFactory {
  constructor(
    private readonly runtime: RuntimeManager,
    private readonly documents: L5xDocumentStore,
    private readonly virtualLadder: VirtualLadderDocumentProvider,
  ) {}

  createDebugAdapterDescriptor(): vscode.ProviderResult<vscode.DebugAdapterDescriptor> {
    return new vscode.DebugAdapterInlineImplementation(
      new PlcDebugSession(this.runtime, this.documents, this.virtualLadder),
    );
  }
}

class PlcDebugSession implements vscode.DebugAdapter {
  private readonly _onDidSendMessage = new vscode.EventEmitter<vscode.DebugProtocolMessage>();
  readonly onDidSendMessage = this._onDidSendMessage.event;
  private nextSeq = 1;
  private nextVariablesReference = 2;
  private nextBreakpointId = 1;
  private readonly variables = new Map<number, StoredVariable>();
  private readonly breakpointIds = new Map<string, number>();
  private readonly sessionBreakpointsBySource = new Map<string, RuntimeBreakpoint[]>();
  private readonly dataBreakpoints = new Map<string, RuntimeBreakpoint>();
  private readonly exceptionFilters = new Set<string>();
  private lastRuntimeEvent: RuntimeEvent | undefined;
  private stoppedRuntimeEvent: RuntimeEvent | undefined;
  private lastRuntimeSnapshot: unknown;
  private pendingUnmappedFault: RuntimeEvent | undefined;
  private stoppedForException = false;
  private runtimeSubscription: vscode.Disposable;

  constructor(
    private readonly runtime: RuntimeManager,
    private readonly documents: L5xDocumentStore,
    _virtualLadder: VirtualLadderDocumentProvider,
  ) {
    this.runtimeSubscription = this.runtime.onDidEvent((event) => {
      const stopEvent = this.eventWithPendingFaultContext(event);
      this.lastRuntimeEvent = stopEvent;
      if (this.shouldStopForException(stopEvent)) {
        this.stoppedForException = true;
        this.stoppedRuntimeEvent = stopEvent;
        this.markRuntimeEventSource(stopEvent);
        this.sendEvent("output", {
          category: "stderr",
          output: `${exceptionDescription(stopEvent)}\n`,
        });
        this.sendEvent("stopped", {
          reason: "exception",
          description: exceptionDescription(stopEvent),
          text: exceptionDescription(stopEvent),
          threadId: 1,
          allThreadsStopped: true,
        });
        this.invalidateVariables();
        void this.cacheRuntimeSnapshot();
      } else if (stopEvent.type === "paused") {
        this.stoppedRuntimeEvent = stopEvent;
        this.markRuntimeEventSource(stopEvent);
        void this.cacheRuntimeSnapshot();
        this.sendEvent("stopped", {
          reason: stoppedReason(stopEvent),
          threadId: 1,
          allThreadsStopped: true,
          hitBreakpointIds: this.hitBreakpointIds(stopEvent),
        });
        this.invalidateVariables();
      } else if (stopEvent.type === "started") {
        this.sendEvent("continued", { threadId: 1, allThreadsContinued: true });
      } else if (stopEvent.type === "fault") {
        if (this.shouldStopForException(stopEvent)) {
          this.stoppedForException = true;
          this.stoppedRuntimeEvent = stopEvent;
          this.markRuntimeEventSource(stopEvent);
          this.sendEvent("output", {
            category: "stderr",
            output: `${exceptionDescription(stopEvent)}\n`,
          });
          this.sendEvent("stopped", {
            reason: "exception",
            description: exceptionDescription(stopEvent),
            text: exceptionDescription(stopEvent),
            threadId: 1,
            allThreadsStopped: true,
          });
          this.invalidateVariables();
          void this.cacheRuntimeSnapshot();
        }
      } else if (stopEvent.type === "stopped") {
        if (this.stoppedForException) return;
        void setCurrentLadderInstruction(undefined);
        this.sendEvent("terminated");
      }
    });
  }

  handleMessage(message: vscode.DebugProtocolMessage): void {
    const request = message as {
      arguments?: Record<string, unknown>;
      command?: string;
      seq?: number;
      type?: string;
    };
    if (request.type !== "request") return;
    void this.handleRequest(request).catch((error) => {
      this.sendResponse(
        request,
        false,
        undefined,
        error instanceof Error ? error.message : String(error),
      );
    });
  }

  dispose(): void {
    this.runtimeSubscription.dispose();
    this._onDidSendMessage.dispose();
  }

  private invalidateVariables(): void {
    this.variables.clear();
    this.nextVariablesReference = 2;
    this.sendEvent("invalidated", { areas: ["variables"] });
  }

  private async handleRequest(request: {
    arguments?: Record<string, unknown>;
    command?: string;
    seq?: number;
  }): Promise<void> {
    switch (request.command) {
      case "initialize":
        this.sendResponse(request, true, {
          supportsConfigurationDoneRequest: true,
          supportsTerminateRequest: true,
          supportsConditionalBreakpoints: true,
          supportsHitConditionalBreakpoints: true,
          supportsLogPoints: true,
          supportsDataBreakpoints: true,
          supportsEvaluateForHovers: true,
          supportsSetVariable: true,
          supportsSetExpression: true,
          supportsBreakpointLocationsRequest: true,
          supportsLoadedSourcesRequest: true,
          supportsCompletionsRequest: true,
          supportsExceptionInfoRequest: true,
          supportsExceptionFilterOptions: true,
          supportsInvalidatedEvent: true,
          exceptionBreakpointFilters: [
            { filter: "plcFaults", label: "PLC major/fatal faults", supportsCondition: true },
            { filter: "minorFaults", label: "PLC minor faults", supportsCondition: true },
            { filter: "instructionErrors", label: "Instruction errors", supportsCondition: true },
          ],
        });
        this.sendEvent("initialized");
        break;
      case "launch":
        await this.launch(request.arguments);
        this.sendResponse(request);
        this.sendEvent("thread", { reason: "started", threadId: 1 });
        break;
      case "attach":
        await this.attach(request.arguments);
        this.sendResponse(request);
        this.sendEvent("thread", { reason: "started", threadId: 1 });
        break;
      case "threads":
        this.sendResponse(request, true, { threads: [{ id: 1, name: "PLC runtime" }] });
        break;
      case "stackTrace":
        this.sendResponse(request, true, this.stackTrace());
        break;
      case "scopes":
        this.sendResponse(request, true, { scopes: await this.scopesFor(request.arguments) });
        break;
      case "variables":
        this.sendResponse(request, true, {
          variables: await this.variablesFor(request.arguments),
        });
        break;
      case "configurationDone":
        this.sendResponse(request);
        break;
      case "setBreakpoints":
        const breakpoints = this.setBreakpoints(request.arguments);
        this.sendResponse(request, true, {
          breakpoints: requestedBreakpoints(request.arguments).map((breakpoint, index) => ({
            id: breakpoints[index] ? this.idForBreakpoint(breakpoints[index]) : undefined,
            verified: true,
            line: breakpoint.line,
          })),
        });
        break;
      case "breakpointLocations":
        this.sendResponse(request, true, {
          breakpoints: [{ line: numberArg(request.arguments, "line") ?? 1, column: 1 }],
        });
        break;
      case "dataBreakpointInfo":
        this.sendResponse(request, true, this.dataBreakpointInfo(request.arguments));
        break;
      case "setDataBreakpoints":
        this.setDataBreakpoints(request.arguments);
        this.sendResponse(request, true, {
          breakpoints: requestedDataBreakpoints(request.arguments).map(() => ({ verified: true })),
        });
        break;
      case "setExceptionBreakpoints":
        this.setExceptionBreakpoints(request.arguments);
        this.sendResponse(request);
        break;
      case "exceptionInfo":
        this.sendResponse(request, true, this.exceptionInfo());
        break;
      case "evaluate":
        this.sendResponse(request, true, await this.evaluate(request.arguments));
        break;
      case "setExpression":
        this.sendResponse(request, true, await this.setExpression(request.arguments));
        break;
      case "setVariable":
        this.sendResponse(request, true, await this.setVariable(request.arguments));
        break;
      case "loadedSources":
        this.sendResponse(request, true, { sources: this.loadedSources() });
        break;
      case "modules":
        this.sendResponse(request, true, { modules: this.loadedModules() });
        break;
      case "completions":
        this.sendResponse(request, true, { targets: await this.completions(request.arguments) });
        break;
      case "continue":
        this.stoppedForException = false;
        this.pendingUnmappedFault = undefined;
        this.stoppedRuntimeEvent = undefined;
        this.lastRuntimeSnapshot = undefined;
        void setCurrentLadderInstruction(undefined);
        this.runtime.continue();
        this.sendResponse(request, true, { allThreadsContinued: true });
        break;
      case "pause":
        this.stoppedForException = false;
        this.pendingUnmappedFault = undefined;
        this.stoppedRuntimeEvent = undefined;
        this.runtime.pause();
        this.sendResponse(request);
        break;
      case "next":
        this.stoppedForException = false;
        this.pendingUnmappedFault = undefined;
        this.stoppedRuntimeEvent = undefined;
        this.runtime.step(this.stepOverMode());
        this.sendResponse(request);
        break;
      case "stepIn":
        this.stoppedForException = false;
        this.pendingUnmappedFault = undefined;
        this.stoppedRuntimeEvent = undefined;
        this.runtime.step(this.stepIntoMode());
        this.sendResponse(request);
        break;
      case "stepOut":
        this.stoppedForException = false;
        this.pendingUnmappedFault = undefined;
        this.stoppedRuntimeEvent = undefined;
        this.runtime.step("rung");
        this.sendResponse(request);
        break;
      case "disconnect":
      case "terminate":
        await this.runtime.disconnect();
        await setCurrentLadderInstruction(undefined);
        this.sendResponse(request);
        this.sendEvent("terminated");
        break;
      default:
        this.sendResponse(request);
        break;
    }
  }

  private async launch(args: Record<string, unknown> | undefined): Promise<void> {
    const document = await this.resolveLaunchDocument(args);
    if (!document) throw new Error("Open an L5X file or set plc-runtime.program before launching.");
    await this.runtime.startEmbedded(document);
  }

  private async attach(args: Record<string, unknown> | undefined): Promise<void> {
    const url = typeof args?.url === "string" ? args.url : undefined;
    if (!url) throw new Error("Attach requires a runtime URL.");
    await this.runtime.connectExternal(url);
  }

  private async resolveLaunchDocument(
    args: Record<string, unknown> | undefined,
  ): Promise<PlcL5xDocument | undefined> {
    const rawProgram = typeof args?.program === "string" ? args.program.trim() : undefined;
    const program = rawProgram && !rawProgram.includes("${") ? rawProgram : undefined;
    const uri =
      program && program !== "${file}"
        ? vscode.Uri.file(program)
        : vscode.window.activeTextEditor?.document.uri;
    if (uri) {
      const existing = this.documents.get(uri);
      if (existing) return existing;
      if (uri.scheme === "file" && uri.fsPath.toLowerCase().endsWith(".l5x")) {
        const bytes = await vscode.workspace.fs.readFile(uri);
        const document = new PlcL5xDocument(uri, Buffer.from(bytes).toString("utf8"));
        this.documents.set(document);
        return document;
      }
    }
    return this.documents.all()[0];
  }

  private setBreakpoints(args: Record<string, unknown> | undefined): RuntimeBreakpoint[] {
    const uri = sourceUriFromSetBreakpoints(args);
    if (!uri || uri.scheme !== plcLadderScheme) return [];
    const key = uri.toString();
    const breakpoints = requestedBreakpoints(args);
    const runtimeBreakpoints = breakpoints.map((breakpoint) => ({
      kind: "instruction" as const,
      instructionId: instructionIdFromLadderSourceUri(uri),
      condition: stringValue(breakpoint.condition),
      hitCondition: stringValue(breakpoint.hitCondition),
      logMessage: stringValue(breakpoint.logMessage),
    }));
    if (runtimeBreakpoints.length === 0) this.sessionBreakpointsBySource.delete(key);
    else this.sessionBreakpointsBySource.set(key, runtimeBreakpoints);
    this.syncRuntimeBreakpoints();
    return runtimeBreakpoints;
  }

  private setDataBreakpoints(args: Record<string, unknown> | undefined): void {
    this.dataBreakpoints.clear();
    for (const breakpoint of requestedDataBreakpoints(args)) {
      if (!breakpoint.dataId) continue;
      this.dataBreakpoints.set(breakpoint.dataId, {
        kind: "tag",
        path: breakpoint.dataId,
        access: accessFromDataBreakpoint(breakpoint.accessType),
        condition: stringValue(breakpoint.condition),
        hitCondition: stringValue(breakpoint.hitCondition),
      });
    }
    this.syncRuntimeBreakpoints();
  }

  private setExceptionBreakpoints(args: Record<string, unknown> | undefined): void {
    this.exceptionFilters.clear();
    for (const filter of requestedExceptionFilters(args)) this.exceptionFilters.add(filter);
  }

  private syncRuntimeBreakpoints(): void {
    this.runtime.setAdapterBreakpoints(
      [...this.sessionBreakpointsBySource.values(), [...this.dataBreakpoints.values()]].flat(),
    );
  }

  private idForBreakpoint(breakpoint: RuntimeBreakpoint): number {
    const key = breakpointKey(breakpoint);
    const existing = this.breakpointIds.get(key);
    if (existing !== undefined) return existing;
    const id = this.nextBreakpointId++;
    this.breakpointIds.set(key, id);
    return id;
  }

  private hitBreakpointIds(event: RuntimeEvent): number[] | undefined {
    const breakpoint = runtimeBreakpointFromEvent(event);
    if (!breakpoint) return undefined;
    return [this.idForBreakpoint(breakpoint)];
  }

  private stepIntoMode(): RuntimeStepMode {
    const opcode = this.currentInstructionOpcode();
    if (opcode === "fb.call" || opcode === "function.call") return "into-fb";
    if (opcode === "aoi.call") return "into-aoi";
    return "instruction";
  }

  private stepOverMode(): RuntimeStepMode {
    const opcode = this.currentInstructionOpcode();
    if (opcode === "fb.call" || opcode === "function.call") return "over-fb";
    if (opcode === "aoi.call") return "over-aoi";
    return "instruction";
  }

  private currentInstructionOpcode(): string | undefined {
    const event = this.lastRuntimeEvent?.debugEvent;
    const debugEvent =
      event?.name === "breakpoint:hit"
        ? (event.payload as { event?: { payload?: unknown } } | undefined)?.event
        : event;
    const instruction = (debugEvent?.payload as { instruction?: { opcode?: string } } | undefined)
      ?.instruction;
    return instruction?.opcode;
  }

  private stackTrace(): Record<string, unknown> {
    const stoppedEvent = this.stoppedRuntimeEvent ?? this.lastRuntimeEvent;
    const frames: Array<Record<string, unknown>> = [];
    const instructionId = faultInstructionId(stoppedEvent);
    const exceptionLocation = instructionId ? this.locationForFrame(instructionId) : undefined;
    if (exceptionLocation) {
      frames.push({
        id: 1,
        name: exceptionDescription(stoppedEvent),
        source: exceptionLocation.source,
        line: exceptionLocation.line,
        column: exceptionLocation.column,
      });
    }
    const stack = stoppedEvent?.debugEvent?.stack ?? [];
    for (const frame of [...stack].reverse()) {
      if (frame.id === instructionId) continue;
      const location = frame.id ? this.locationForFrame(frame.id) : undefined;
      if (!location) continue;
      frames.push({
        id: frames.length + 1,
        name: `${frame.kind ?? "frame"}${frame.name ? `: ${frame.name}` : ""}`,
        source: location.source,
        line: location.line,
        column: location.column,
      });
    }
    if (frames.length === 0) {
      const fallbackLocation = this.fallbackLocationForFrame();
      frames.push({
        id: 1,
        name: "PLC scan",
        source: fallbackLocation?.source,
        line: fallbackLocation?.line ?? 1,
        column: fallbackLocation?.column ?? 1,
      });
    }
    return { stackFrames: frames, totalFrames: frames.length };
  }

  private async scopesFor(
    _args: Record<string, unknown> | undefined,
  ): Promise<Array<Record<string, unknown>>> {
    const snapshot = await this.safeSnapshot();
    const tagValues = tagsFromSnapshot(snapshot);
    this.variables.clear();
    this.nextVariablesReference = 2;
    const scopes = Object.entries(tagValues)
      .filter(([, value]) => hasChildren(value))
      .map(([scope, value]) => ({
        name: scope === "global" ? "Controller" : readableScope(scope),
        variablesReference: this.storeVariable({
          value,
          path: scope === "global" ? "Controller" : readableScope(scope),
        }),
        expensive: false,
      }));
    if (scopes.length > 0) return scopes;
    return [
      {
        name: "Runtime Snapshot",
        variablesReference: this.storeVariable({ value: snapshot }),
        expensive: true,
      },
    ];
  }

  private shouldStopForException(event: RuntimeEvent): boolean {
    if (this.stoppedForException) return false;
    if (event.debugEvent?.name !== "fault:raise" && event.type !== "fault") return false;
    if (isMinorFaultEvent(event)) return this.exceptionFilters.has("minorFaults");
    const hasInstruction = Boolean(faultInstructionId(event));
    if (hasInstruction && this.exceptionFilters.has("instructionErrors")) return true;
    if (this.exceptionFilters.has("plcFaults")) {
      // If both filters are enabled, prefer the following instruction-level fault when available.
      if (!hasInstruction && this.exceptionFilters.has("instructionErrors")) return false;
      return true;
    }
    return false;
  }

  private eventWithPendingFaultContext(event: RuntimeEvent): RuntimeEvent {
    if (event.debugEvent?.name !== "fault:raise") return event;
    const instructionId = faultInstructionId(event);
    if (!instructionId) {
      this.pendingUnmappedFault = event;
      return event;
    }
    const pendingFault = faultFromEvent(this.pendingUnmappedFault);
    this.pendingUnmappedFault = undefined;
    const currentFault = faultFromEvent(event);
    if (!pendingFault?.message || pendingFault.message !== currentFault?.message) return event;
    const currentPayload = isRecord(event.debugEvent.payload) ? event.debugEvent.payload : {};
    const currentMetadata = isRecord(currentPayload.metadata) ? currentPayload.metadata : undefined;
    return {
      ...event,
      message: pendingFault.message,
      debugEvent: {
        ...event.debugEvent,
        payload: {
          ...currentPayload,
          code: pendingFault.code ?? currentFault?.code,
          message: pendingFault.message,
          metadata: currentMetadata,
        },
      },
    };
  }

  private exceptionInfo(): Record<string, unknown> {
    const stoppedEvent = this.stoppedRuntimeEvent ?? this.lastRuntimeEvent;
    const fault = faultFromEvent(stoppedEvent);
    const description = exceptionDescription(stoppedEvent);
    return {
      exceptionId: fault?.code ?? stoppedEvent?.debugEvent?.name ?? "PLC_FAULT",
      description,
      breakMode: "always",
      details: {
        message: description,
        typeName: fault?.code ?? stoppedEvent?.debugEvent?.name ?? "PLC fault",
        stackTrace: exceptionStackTrace(stoppedEvent),
      },
    };
  }

  private locationForFrame(id: string): StackFrameLocation | undefined {
    for (const document of this.documents.all()) {
      for (const routine of document.model.routines.all) {
        for (const rung of routine.rungs) {
          const rungRuntimeId = document.sourceMap?.rungToRuntime[rung.id];
          if (rung.id === id || rungRuntimeId === id) {
            return {
              source: ladderRoutineFrameSource(document, routine),
              line: Math.max(1, Number(rung.number) + 1 || 1),
              column: 1,
            };
          }
          const instruction = parseRungInstructions({
            routineId: routine.id,
            rungId: rung.id,
            rungNumber: rung.number,
            text: rung.text,
          }).find((item) => item.id === id);
          if (instruction) {
            return {
              source: ladderRoutineFrameSource(document, routine),
              line: Math.max(1, Number(rung.number) + 1 || 1),
              column: instruction.start + 1,
            };
          }
        }
      }
    }
    return undefined;
  }

  private fallbackLocationForFrame(): StackFrameLocation | undefined {
    for (const document of this.documents.all()) {
      const routine = document.model.routines.all.find((candidate) => candidate.type === "RLL");
      if (!routine) continue;
      return {
        source: ladderRoutineFrameSource(document, routine),
        line: 1,
        column: 1,
      };
    }
    return undefined;
  }

  private markRuntimeEventSource(event: RuntimeEvent): void {
    const instructionId = currentInstructionId(event);
    if (!instructionId) return;
    void setCurrentLadderInstruction(instructionId);
  }

  private async variablesFor(args: Record<string, unknown> | undefined): Promise<DebugVariable[]> {
    const reference = typeof args?.variablesReference === "number" ? args.variablesReference : 0;
    if (reference === 1) {
      const snapshot = await this.safeSnapshot();
      const tagValues = tagsFromSnapshot(snapshot);
      return Object.entries(tagValues).map(([scope, value]) => {
        const name = scope === "global" ? "Controller" : readableScope(scope);
        return this.toDebugVariable(name, value, name);
      });
    }
    const stored = this.variables.get(reference);
    if (!stored) return [];
    return Object.entries(asChildren(stored.value)).map(([name, value]) =>
      this.toDebugVariable(name, value, childPath(stored.path, name, Array.isArray(stored.value))),
    );
  }

  private toDebugVariable(name: string, value: unknown, path?: string): DebugVariable {
    return {
      name,
      value: formatValue(value),
      type: typeName(value),
      evaluateName: path,
      variablesReference: hasChildren(value) ? this.storeVariable({ value, path }) : 0,
    };
  }

  private storeVariable(value: StoredVariable): number {
    const reference = this.nextVariablesReference++;
    this.variables.set(reference, value);
    return reference;
  }

  private async evaluate(args: Record<string, unknown> | undefined): Promise<DebugEvaluateResult> {
    const expression = stringValue(args?.expression)?.trim() ?? "";
    const assignment = /^(.+?)\s*:?=\s*(.+)$/.exec(expression);
    if (assignment) {
      const path = runtimeWritePath(assignment[1]?.trim() ?? "");
      const value = parseInputValue(assignment[2]?.trim() ?? "");
      await this.runtime.writeTag(path, value);
      return this.toEvaluateResult(await this.runtime.readTag(path), path);
    }
    const snapshot = await this.safeSnapshot();
    const evaluated = evaluateSnapshotExpression(
      snapshot,
      expression,
      this.currentRuntimeScopeNames(),
    );
    if (evaluated.found) return this.toEvaluateResult(evaluated.value, evaluated.path);
    try {
      return this.toEvaluateResult(
        await this.runtime.readTag(runtimeWritePath(expression)),
        expression,
      );
    } catch (error) {
      return this.toEvaluateResult(
        error instanceof Error ? error.message : String(error),
        expression,
      );
    }
  }

  private async safeSnapshot(): Promise<unknown> {
    try {
      const snapshot = await this.runtime.snapshot();
      this.lastRuntimeSnapshot = snapshot;
      return snapshot;
    } catch (error) {
      if (this.lastRuntimeSnapshot !== undefined) return this.lastRuntimeSnapshot;
      throw error;
    }
  }

  private async cacheRuntimeSnapshot(): Promise<void> {
    try {
      this.lastRuntimeSnapshot = await this.runtime.snapshot();
      this.sendEvent("invalidated", { areas: ["variables"] });
    } catch {
      // Some runtimes close immediately after a fatal fault; keep any prior snapshot.
    }
  }

  private async setExpression(args: Record<string, unknown> | undefined): Promise<DebugVariable> {
    const expression = stringValue(args?.expression)?.trim() ?? "";
    const value = parseInputValue(stringValue(args?.value)?.trim() ?? "");
    const path = runtimeWritePath(expression);
    await this.runtime.writeTag(path, value);
    return this.toDebugVariable(expression, await this.runtime.readTag(path), path);
  }

  private async setVariable(args: Record<string, unknown> | undefined): Promise<DebugVariable> {
    const reference = typeof args?.variablesReference === "number" ? args.variablesReference : 0;
    const parent = this.variables.get(reference);
    const name = stringValue(args?.name)?.trim() ?? "";
    const path = childPath(parent?.path, name, Array.isArray(parent?.value)) ?? name;
    const value = parseInputValue(stringValue(args?.value)?.trim() ?? "");
    const runtimePath = runtimeWritePath(path);
    await this.runtime.writeTag(runtimePath, value);
    return this.toDebugVariable(name, await this.runtime.readTag(runtimePath), path);
  }

  private toEvaluateResult(value: unknown, path: string): DebugEvaluateResult {
    return {
      result: formatEvaluateValue(value),
      type: typeName(value),
      variablesReference: hasChildren(value) ? this.storeVariable({ value, path }) : 0,
      evaluateName: path,
    };
  }

  private dataBreakpointInfo(args: Record<string, unknown> | undefined): Record<string, unknown> {
    const name = stringValue(args?.name);
    const variableReference =
      typeof args?.variablesReference === "number" ? args.variablesReference : undefined;
    const parent = variableReference ? this.variables.get(variableReference) : undefined;
    const path = name
      ? (childPath(parent?.path, name, Array.isArray(parent?.value)) ?? name)
      : undefined;
    return path
      ? {
          dataId: path,
          description: path,
          accessTypes: ["read", "write", "readWrite"],
          canPersist: true,
        }
      : { dataId: null, description: "No PLC tag selected" };
  }

  private loadedSources(): Array<{ name: string; path: string }> {
    return this.documents.all().map((document) => ({
      name: document.uri.fsPath || document.uri.toString(),
      path: document.uri.toString(),
    }));
  }

  private loadedModules(): Array<{ id: number; name: string; path?: string }> {
    return this.documents.all().map((document, index) => ({
      id: index + 1,
      name: document.model.controller.name,
      path: document.uri.fsPath || document.uri.toString(),
    }));
  }

  private async completions(
    args: Record<string, unknown> | undefined,
  ): Promise<Array<{ label: string; type?: string }>> {
    const text = stringValue(args?.text)?.slice(0, numberArg(args, "column") ?? undefined) ?? "";
    const prefix = /[A-Za-z_][\w.[\],+-]*$/.exec(text)?.[0]?.toLowerCase() ?? "";
    const snapshot = await this.runtime.snapshot();
    const tags = tagsFromSnapshot(snapshot);
    const candidates = new Set<string>();
    for (const scopeName of ["global", ...this.currentRuntimeScopeNames()]) {
      const scope = scopeValueByName(tags, scopeName);
      if (!isRecord(scope)) continue;
      for (const name of Object.keys(scope)) candidates.add(name);
    }
    return [...candidates]
      .filter((name) => name.toLowerCase().startsWith(prefix))
      .sort((left, right) => left.localeCompare(right))
      .slice(0, 100)
      .map((label) => ({ label, type: "variable" }));
  }

  private currentRuntimeScopeNames(): string[] {
    const names = new Set<string>();
    const stoppedEvent = this.stoppedRuntimeEvent ?? this.lastRuntimeEvent;
    for (const frame of stoppedEvent?.debugEvent?.stack ?? []) {
      const location = frame.id ? this.routineLocationForRuntimeId(frame.id) : undefined;
      if (location?.programName) names.add(location.programName);
      if (frame.name) names.add(frame.name);
    }
    const instructionId = faultInstructionId(stoppedEvent);
    const location = instructionId ? this.routineLocationForRuntimeId(instructionId) : undefined;
    if (location?.programName) names.add(location.programName);
    return [...names];
  }

  private routineLocationForRuntimeId(
    id: string,
  ): { programName?: string; routineName: string } | undefined {
    for (const document of this.documents.all()) {
      for (const routine of document.model.routines.all) {
        if (document.sourceMap?.rungToRuntime[routine.id] === id) {
          return { programName: routine.programName, routineName: routine.name };
        }
        for (const rung of routine.rungs) {
          if (rung.id === id || document.sourceMap?.rungToRuntime[rung.id] === id) {
            return { programName: routine.programName, routineName: routine.name };
          }
          const instruction = parseRungInstructions({
            routineId: routine.id,
            rungId: rung.id,
            rungNumber: rung.number,
            text: rung.text,
          }).find((item) => item.id === id);
          if (instruction) return { programName: routine.programName, routineName: routine.name };
        }
      }
    }
    return undefined;
  }

  private sendResponse(
    request: { command?: string; seq?: number },
    success = true,
    body?: unknown,
    message?: string,
  ): void {
    this._onDidSendMessage.fire({
      type: "response",
      seq: this.nextSeq++,
      request_seq: request.seq ?? 0,
      success,
      command: request.command ?? "unknown",
      body,
      message,
    } as vscode.DebugProtocolMessage);
  }

  private sendEvent(event: string, body?: unknown): void {
    this._onDidSendMessage.fire({
      type: "event",
      seq: this.nextSeq++,
      event,
      body,
    } as vscode.DebugProtocolMessage);
  }
}

interface DebugVariable {
  name: string;
  value: string;
  type?: string;
  evaluateName?: string;
  variablesReference: number;
}

interface DebugEvaluateResult {
  result: string;
  type?: string;
  evaluateName?: string;
  variablesReference: number;
}

interface StoredVariable {
  value: unknown;
  path?: string;
}

interface StackFrameLocation {
  source: { name: string; path: string; presentationHint: "normal" };
  line: number;
  column: number;
}

function ladderRoutineFrameSource(
  document: PlcL5xDocument,
  routine: RoutineNode,
): StackFrameLocation["source"] {
  const ownerName = routine.aoiName ?? routine.programName ?? document.model.controller.name;
  return {
    name: `${ownerName}/${routine.name}`,
    path: createVirtualLadderRoutineSource(document, routine).toString(),
    presentationHint: "normal",
  };
}

function requestedBreakpoints(
  args: Record<string, unknown> | undefined,
): Array<{ line?: number; condition?: unknown; hitCondition?: unknown; logMessage?: unknown }> {
  const breakpoints = args?.breakpoints;
  return Array.isArray(breakpoints)
    ? (breakpoints as Array<{
        line?: number;
        condition?: unknown;
        hitCondition?: unknown;
        logMessage?: unknown;
      }>)
    : [];
}

function requestedDataBreakpoints(args: Record<string, unknown> | undefined): Array<{
  dataId?: string;
  accessType?: unknown;
  condition?: unknown;
  hitCondition?: unknown;
}> {
  const breakpoints = args?.breakpoints;
  return Array.isArray(breakpoints)
    ? (breakpoints as Array<{
        dataId?: string;
        accessType?: unknown;
        condition?: unknown;
        hitCondition?: unknown;
      }>)
    : [];
}

function requestedExceptionFilters(args: Record<string, unknown> | undefined): string[] {
  const output = new Set<string>();
  const filters = args?.filters;
  if (Array.isArray(filters)) {
    for (const filter of filters) {
      if (typeof filter === "string") output.add(filter);
    }
  }
  const filterOptions = args?.filterOptions;
  if (Array.isArray(filterOptions)) {
    for (const option of filterOptions) {
      if (isRecord(option) && typeof option.filterId === "string") output.add(option.filterId);
    }
  }
  return [...output];
}

function sourceUriFromSetBreakpoints(
  args: Record<string, unknown> | undefined,
): vscode.Uri | undefined {
  const source = args?.source as { name?: unknown; path?: unknown } | undefined;
  const value =
    typeof source?.path === "string"
      ? source.path
      : typeof source?.name === "string"
        ? source.name
        : undefined;
  if (!value) return undefined;
  try {
    return vscode.Uri.parse(value);
  } catch {
    return undefined;
  }
}

function stoppedReason(event: RuntimeEvent): string {
  const name = event.debugEvent?.name;
  if (name === "breakpoint:hit") return "breakpoint";
  if (name?.includes("error") || name === "fault:raise" || event.type === "fault")
    return "exception";
  if (event.message?.toLowerCase().includes("step")) return "step";
  return event.message?.toLowerCase().includes("pause") ? "pause" : "breakpoint";
}

function exceptionDescription(event: RuntimeEvent | undefined): string {
  const fault = faultFromEvent(event);
  if (fault?.code && fault.message) return `${fault.code}: ${fault.message}`;
  if (fault?.message) return fault.message;
  if (event?.debugEvent?.name === "instruction:error") {
    const payload = event.debugEvent.payload;
    if (isRecord(payload) && typeof payload.error === "string") return payload.error;
    return "Instruction error";
  }
  return event?.message ?? "PLC fault";
}

function exceptionStackTrace(event: RuntimeEvent | undefined): string | undefined {
  const eventPayload = event?.debugEvent?.payload;
  if (isRecord(eventPayload)) {
    const eventInstruction = eventPayload.instruction;
    if (isRecord(eventInstruction)) {
      const source = isRecord(eventInstruction.source) ? eventInstruction.source : undefined;
      const sourceName = typeof source?.sourceName === "string" ? source.sourceName : undefined;
      const line = typeof source?.line === "number" ? source.line : undefined;
      return [
        `${String(eventInstruction.opcode ?? "instruction")} ${String(eventInstruction.id ?? "")}`.trim(),
        sourceName || line !== undefined
          ? `at ${sourceName ?? "ladder"}${line !== undefined ? `:${line}` : ""}`
          : undefined,
      ]
        .filter(Boolean)
        .join("\n");
    }
  }
  const fault = faultFromEvent(event);
  const instruction = fault?.metadata?.instruction;
  if (isRecord(instruction)) {
    const source = isRecord(instruction.source) ? instruction.source : undefined;
    const sourceName = typeof source?.sourceName === "string" ? source.sourceName : undefined;
    const line = typeof source?.line === "number" ? source.line : undefined;
    return [
      `${String(instruction.opcode ?? "instruction")} ${String(instruction.id ?? "")}`.trim(),
      sourceName || line !== undefined
        ? `at ${sourceName ?? "ladder"}${line !== undefined ? `:${line}` : ""}`
        : undefined,
    ]
      .filter(Boolean)
      .join("\n");
  }
  const stack = event?.debugEvent?.stack;
  if (!Array.isArray(stack) || stack.length === 0) return undefined;
  return stack
    .map((frame) => `${frame.kind ?? "frame"}${frame.name ? ` ${frame.name}` : ""}`)
    .join("\n");
}

function faultInstructionId(event: RuntimeEvent | undefined): string | undefined {
  const eventPayload = event?.debugEvent?.payload;
  if (isRecord(eventPayload)) {
    const eventInstruction = eventPayload.instruction;
    if (isRecord(eventInstruction) && typeof eventInstruction.id === "string")
      return eventInstruction.id;
  }
  const fault = faultFromEvent(event);
  const instruction = fault?.metadata?.instruction;
  return isRecord(instruction) && typeof instruction.id === "string" ? instruction.id : undefined;
}

function currentInstructionId(event: RuntimeEvent | undefined): string | undefined {
  if (!event) return undefined;
  const breakpoint = runtimeBreakpointFromEvent(event);
  if (breakpoint?.kind === "instruction") return breakpoint.instructionId;
  const faultId = faultInstructionId(event);
  if (faultId) return faultId;
  const payload = event.debugEvent?.payload;
  if (isRecord(payload)) {
    const instruction = payload.instruction;
    if (isRecord(instruction) && typeof instruction.id === "string") return instruction.id;
    const nestedEvent = payload.event;
    if (isRecord(nestedEvent)) {
      const nestedPayload = nestedEvent.payload;
      if (isRecord(nestedPayload)) {
        const nestedInstruction = nestedPayload.instruction;
        if (isRecord(nestedInstruction) && typeof nestedInstruction.id === "string")
          return nestedInstruction.id;
      }
    }
  }
  if (event.sourceRef) return event.sourceRef;
  const stackId = event.debugEvent?.stack?.at(-1)?.id;
  return typeof stackId === "string" ? stackId : undefined;
}

function faultFromEvent(event: RuntimeEvent | undefined):
  | {
      code?: string;
      message?: string;
      severity?: string;
      metadata?: { instruction?: unknown };
    }
  | undefined {
  const payload = event?.debugEvent?.payload;
  if (!isRecord(payload)) return undefined;
  const metadata = isRecord(payload.metadata) ? payload.metadata : undefined;
  return {
    code: typeof payload.code === "string" ? payload.code : undefined,
    message: typeof payload.message === "string" ? payload.message : undefined,
    severity: typeof payload.severity === "string" ? payload.severity : undefined,
    metadata,
  };
}

function isMinorFaultEvent(event: RuntimeEvent): boolean {
  return faultFromEvent(event)?.severity === "minor";
}

function breakpointKey(breakpoint: RuntimeBreakpoint): string {
  if (breakpoint.kind === "instruction") return `instruction:${breakpoint.instructionId}`;
  return `tag:${breakpoint.path}:${breakpoint.access ?? ""}`;
}

function runtimeBreakpointFromEvent(event: RuntimeEvent): RuntimeBreakpoint | undefined {
  const payload = event.debugEvent?.payload as { breakpoint?: { input?: unknown } } | undefined;
  return isRuntimeBreakpoint(payload?.breakpoint?.input) ? payload.breakpoint.input : undefined;
}

function isRuntimeBreakpoint(value: unknown): value is RuntimeBreakpoint {
  if (!isRecord(value)) return false;
  if (value.kind === "instruction") return typeof value.instructionId === "string";
  if (value.kind === "tag") return typeof value.path === "string";
  return false;
}

function tagsFromSnapshot(snapshot: unknown): Record<string, unknown> {
  if (!isRecord(snapshot)) return {};
  const tags = snapshot.tags;
  if (isRecord(tags)) return isRecord(tags.values) ? tags.values : tags;
  const values = snapshot.values;
  if (isRecord(values)) return values;
  return {};
}

function evaluateSnapshotExpression(
  snapshot: unknown,
  expression: string,
  preferredScopes: string[],
): { found: true; path: string; value: unknown } | { found: false } {
  const tags = tagsFromSnapshot(snapshot);
  const trimmed = expression.trim();
  if (!trimmed) return { found: false };
  const literal = parseInputValue(trimmed);
  if (literal !== trimmed) return { found: true, path: trimmed, value: literal };

  const scopeOnly = scopeValueByName(tags, trimmed);
  if (scopeOnly !== undefined) return { found: true, path: trimmed, value: scopeOnly };

  const scoped = /^([A-Za-z_][\w -]*|Controller|global)\.(.+)$/.exec(trimmed);
  if (scoped) {
    const scopeName = scoped[1] ?? "";
    const path = scoped[2] ?? "";
    const scopeValue = scopeValueByName(tags, scopeName);
    const value = valueAtTagPath(scopeValue, path);
    return value.found ? { ...value, path: `${scopeName}.${path}` } : { found: false };
  }

  for (const scopeName of [...preferredScopes, "global"]) {
    const scopeValue = scopeValueByName(tags, scopeName);
    const value = valueAtTagPath(scopeValue, trimmed);
    if (value.found) {
      const label = scopeName === "global" ? trimmed : `${readableScope(scopeName)}.${trimmed}`;
      return { ...value, path: label };
    }
  }

  const matches = Object.entries(tags)
    .map(([scopeName, scopeValue]) => ({ scopeName, value: valueAtTagPath(scopeValue, trimmed) }))
    .filter(
      (item): item is { scopeName: string; value: { found: true; value: unknown } } =>
        item.value.found,
    );
  if (matches.length !== 1) return { found: false };
  const [match] = matches;
  if (!match) return { found: false };
  const label =
    match.scopeName === "global" ? trimmed : `${readableScope(match.scopeName)}.${trimmed}`;
  return { found: true, path: label, value: match.value.value };
}

function scopeValueByName(tags: Record<string, unknown>, name: string): unknown {
  if (name === "Controller" || name === "global") return tags.global;
  return (
    tags[name] ??
    Object.entries(tags).find(([scope]) => readableScope(scope) === name)?.[1] ??
    Object.entries(tags).find(
      ([scope]) => readableScope(scope).toLowerCase() === name.toLowerCase(),
    )?.[1]
  );
}

function valueAtTagPath(
  root: unknown,
  path: string,
): { found: true; value: unknown } | { found: false } {
  if (!isRecord(root)) return { found: false };
  const segments = tagPathSegments(path);
  if (segments.length === 0) return { found: false };
  let value: unknown = root;
  for (const segment of segments) {
    if (typeof segment === "string") {
      if (!isRecord(value) || !Object.prototype.hasOwnProperty.call(value, segment))
        return { found: false };
      value = value[segment];
    } else {
      if (!Array.isArray(value)) return { found: false };
      for (const index of segment) {
        if (!Array.isArray(value) || index < 0 || index >= value.length) return { found: false };
        value = value[index];
      }
    }
  }
  return { found: true, value };
}

function tagPathSegments(path: string): Array<string | number[]> {
  const segments: Array<string | number[]> = [];
  let index = 0;
  while (index < path.length) {
    if (path[index] === ".") {
      index++;
      continue;
    }
    if (path[index] === "[") {
      const end = path.indexOf("]", index);
      if (end < 0) return [];
      const values = path
        .slice(index + 1, end)
        .split(",")
        .map((part) => Number(part.trim()));
      if (values.some((value) => !Number.isInteger(value))) return [];
      segments.push(values);
      index = end + 1;
      continue;
    }
    const match = /^[A-Za-z_]\w*/.exec(path.slice(index));
    if (!match) return [];
    segments.push(match[0]);
    index += match[0].length;
  }
  return segments;
}

function runtimeWritePath(path: string): string {
  const trimmed = path.trim();
  return /^(Controller|global)\.(.+)$/.exec(trimmed)?.[2] ?? trimmed;
}

function readableScope(scope: string): string {
  try {
    const parsed = JSON.parse(scope) as { kind?: string; programId?: string; routineId?: string };
    return parsed.programId ?? parsed.routineId ?? parsed.kind ?? scope;
  } catch {
    return scope;
  }
}

function childPath(
  parent: string | undefined,
  name: string,
  parentIsArray: boolean,
): string | undefined {
  if (!parent) return name || undefined;
  if (!name) return parent;
  return parentIsArray ? `${parent}[${name}]` : `${parent}.${name}`;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function numberArg(args: Record<string, unknown> | undefined, key: string): number | undefined {
  const value = args?.[key];
  return typeof value === "number" ? value : undefined;
}

function parseInputValue(value: string): unknown {
  if (/^true$/i.test(value)) return true;
  if (/^false$/i.test(value)) return false;
  if (/^null$/i.test(value)) return null;
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  try {
    return JSON.parse(value);
  } catch {
    return value.replace(/^"(.*)"$/, "$1");
  }
}

function accessFromDataBreakpoint(value: unknown): "read" | "write" | "change" | undefined {
  if (value === "read") return "read";
  if (value === "write") return "write";
  if (value === "readWrite") return undefined;
  return "write";
}

function hasChildren(value: unknown): boolean {
  return (
    (Array.isArray(value) && value.length > 0) || (isRecord(value) && Object.keys(value).length > 0)
  );
}

function asChildren(value: unknown): Record<string, unknown> {
  if (Array.isArray(value))
    return Object.fromEntries(value.map((item, index) => [String(index), item]));
  return isRecord(value) ? value : {};
}

function formatValue(value: unknown): string {
  if (Array.isArray(value)) return `Array(${value.length})`;
  if (value === null) return "null";
  if (isRecord(value)) return "{...}";
  if (typeof value === "string") return JSON.stringify(value);
  if (value === undefined) return "undefined";
  return String(value);
}

function formatEvaluateValue(value: unknown): string {
  if (value === undefined) return "undefined";
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value) || isRecord(value)) {
    try {
      return JSON.stringify(value, undefined, 2);
    } catch {
      return formatValue(value);
    }
  }
  return formatValue(value);
}

function typeName(value: unknown): string {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  return typeof value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
