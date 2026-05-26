import * as vscode from "vscode";
import { compileL5xToProgramSource } from "../bridge/l5xToProgramSource";
import { parseVirtualLadderUri } from "../bridge/sourceMap";
import { getPlcConfiguration, type RuntimeMode } from "../configuration";
import { plcLadderScheme } from "../documents/virtualDocuments";
import type { PlcL5xDocument } from "../documents/l5xCustomDocument";
import {
  clearWebviewInstructionBreakpoints,
  onDidChangeWebviewInstructionBreakpoints,
  webviewInstructionBreakpointIds,
} from "../editors/plcWebview";
import type { PlcOutputChannels } from "../logging";
import { log } from "../logging";
import { requireTrustedEndpoint, requireWorkspaceTrust } from "../trust";
import type { RuntimeBreakpoint, RuntimeStepMode } from "./debugProtocol";
import { EmbeddedServerRuntime } from "./embeddedServerRuntime";
import { ExternalRuntimeClient } from "./externalRuntimeClient";
import { runtimeEventToOutput, type RuntimeEvent } from "./runtimeEventMapper";

export class RuntimeManager implements vscode.Disposable {
  private readonly embedded: EmbeddedServerRuntime;
  private readonly external = new ExternalRuntimeClient();
  private activeMode: RuntimeMode | undefined;
  private readonly breakpointSubscription: vscode.Disposable;
  private readonly webviewBreakpointSubscription: vscode.Disposable;
  private adapterBreakpoints: RuntimeBreakpoint[] = [];
  private readonly userTagBreakpoints = new Map<string, Extract<RuntimeBreakpoint, { kind: "tag" }>>();
  private readonly _onDidEvent = new vscode.EventEmitter<RuntimeEvent>();
  readonly onDidEvent = this._onDidEvent.event;
  private readonly _onDidChangeTagBreakpoints = new vscode.EventEmitter<void>();
  readonly onDidChangeTagBreakpoints = this._onDidChangeTagBreakpoints.event;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly channels: PlcOutputChannels,
  ) {
    this.embedded = new EmbeddedServerRuntime(context.extensionPath);
    this.embedded.onDidEvent((event) => this.forwardEvent(event));
    this.external.onDidEvent((event) => this.forwardEvent(event));
    this.breakpointSubscription = vscode.debug.onDidChangeBreakpoints((event) => {
      const disabled = event.changed.filter(
        (breakpoint): breakpoint is vscode.SourceBreakpoint =>
          breakpoint instanceof vscode.SourceBreakpoint &&
          !breakpoint.enabled &&
          breakpoint.location.uri.scheme === plcLadderScheme,
      );
      clearWebviewInstructionBreakpoints(
        [...event.removed, ...disabled]
          .filter(
            (breakpoint): breakpoint is vscode.SourceBreakpoint =>
              breakpoint instanceof vscode.SourceBreakpoint &&
              breakpoint.location.uri.scheme === plcLadderScheme,
          )
          .map((breakpoint) => instructionIdFromLadderUri(breakpoint.location.uri))
          .filter((instructionId) => instructionId.length > 0),
      );
      for (const breakpoint of [...event.removed, ...event.changed]) {
        if (!(breakpoint instanceof vscode.FunctionBreakpoint)) continue;
        const parsed = functionTagBreakpoint(breakpoint);
        if (!parsed) continue;
        if (!breakpoint.enabled || event.removed.includes(breakpoint)) {
          this.userTagBreakpoints.delete(`${parsed.path}:${parsed.access}`);
        }
      }
      if ([...event.added, ...event.removed, ...event.changed].some((breakpoint) => breakpoint instanceof vscode.FunctionBreakpoint && functionTagBreakpoint(breakpoint))) {
        this._onDidChangeTagBreakpoints.fire();
      }
      this.syncBreakpoints();
    });
    this.webviewBreakpointSubscription = onDidChangeWebviewInstructionBreakpoints(() =>
      this.syncBreakpoints(),
    );
  }

  async startEmbedded(document: PlcL5xDocument): Promise<void> {
    if (!requireWorkspaceTrust("Embedded PLC runtime")) return;
    const config = getPlcConfiguration();
    const result = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: "Compiling L5X for embedded PLC runtime",
        cancellable: true,
      },
      (_progress, token) => compileL5xToProgramSource(document.model, token, document.uri, {
        restoreTagValues: config.runtimeRestoreTagValues,
      }),
    );
    document.runtimeCompileResult = result;
    document.sourceMap = result.sourceMap;
    this.channels.runtime.show(true);
    log(
      this.channels.runtime,
      `Starting embedded PLC runtime server for ${document.uri.fsPath || document.uri.toString()}`,
    );
    await this.embedded.start(result.source, config.runtimeWorkerScanIntervalMs, config.runtimeEipPort, config.runtimeEipDebug);
    this.activeMode = "embeddedWorker";
    this.syncBreakpoints();
  }

  async connectExternal(url = getPlcConfiguration().runtimeExternalUrl): Promise<void> {
    if (!requireWorkspaceTrust("External PLC runtime attach")) return;
    if (!(await requireTrustedEndpoint(this.context, "runtime", url))) return;
    this.channels.runtime.show(true);
    log(this.channels.runtime, `Connecting to external PLC runtime ${url}`);
    await this.external.connect(url);
    this.activeMode = "externalJsonRpc";
    this.syncBreakpoints();
  }

  async disconnect(): Promise<void> {
    this.adapterBreakpoints = [];
    await this.embedded.stop();
    await this.external.disconnect();
    this.activeMode = undefined;
  }

  continue(): void {
    if (this.activeMode === "embeddedWorker") this.embedded.continue();
    else if (this.activeMode === "externalJsonRpc") void this.external.continue();
  }

  pause(): void {
    if (this.activeMode === "embeddedWorker") this.embedded.pause();
    else if (this.activeMode === "externalJsonRpc") void this.external.pause();
  }

  stepScan(): void {
    if (this.activeMode === "embeddedWorker") this.embedded.stepScan();
    else if (this.activeMode === "externalJsonRpc") void this.external.stepScan();
  }

  step(mode: RuntimeStepMode): void {
    if (mode === "scan") {
      this.stepScan();
      return;
    }
    if (this.activeMode === "embeddedWorker") this.embedded.step(mode);
    else if (this.activeMode === "externalJsonRpc") void this.external.step(mode);
  }

  snapshot(): Promise<unknown> {
    if (this.activeMode === "embeddedWorker") return this.embedded.snapshot();
    if (this.activeMode === "externalJsonRpc") return this.external.snapshot();
    return Promise.reject(new Error("No active PLC runtime."));
  }

  readTag(path: string): Promise<unknown> {
    if (this.activeMode === "embeddedWorker") return this.embedded.readTag(path);
    if (this.activeMode === "externalJsonRpc") return this.external.readTag(path);
    return Promise.reject(new Error("No active PLC runtime."));
  }

  writeTag(path: string, value: unknown): Promise<unknown> {
    if (this.activeMode === "embeddedWorker") return this.embedded.writeTag(path, value);
    if (this.activeMode === "externalJsonRpc") return this.external.writeTag(path, value);
    return Promise.reject(new Error("No active PLC runtime."));
  }

  dispose(): void {
    this.breakpointSubscription.dispose();
    this.webviewBreakpointSubscription.dispose();
    this._onDidEvent.dispose();
    this._onDidChangeTagBreakpoints.dispose();
    this.embedded.dispose();
    this.external.dispose();
  }

  setAdapterBreakpoints(breakpoints: RuntimeBreakpoint[]): void {
    this.adapterBreakpoints = breakpoints;
    this.syncBreakpoints();
  }

  addTagBreakpoint(path: string, access: "read" | "write" | "change" = "write"): void {
    const trimmed = path.trim();
    if (!trimmed) return;
    const existing = vscode.debug.breakpoints.some(
      (breakpoint) =>
        breakpoint instanceof vscode.FunctionBreakpoint &&
        functionTagBreakpoint(breakpoint)?.path === trimmed &&
        functionTagBreakpoint(breakpoint)?.access === access,
    );
    if (!existing) vscode.debug.addBreakpoints([new vscode.FunctionBreakpoint(tagBreakpointFunctionName(trimmed, access))]);
    this.userTagBreakpoints.set(`${trimmed}:${access}`, { kind: "tag", path: trimmed, access });
    this._onDidChangeTagBreakpoints.fire();
    this.syncBreakpoints();
  }

  removeTagBreakpoint(path: string, access?: "read" | "write" | "change"): void {
    const trimmed = path.trim();
    if (!trimmed) return;
    const remove = vscode.debug.breakpoints.filter(
      (breakpoint): breakpoint is vscode.FunctionBreakpoint => {
        if (!(breakpoint instanceof vscode.FunctionBreakpoint)) return false;
        const parsed = functionTagBreakpoint(breakpoint);
        return parsed?.path === trimmed && (!access || parsed.access === access);
      },
    );
    if (remove.length > 0) vscode.debug.removeBreakpoints(remove);
    if (access) this.userTagBreakpoints.delete(`${trimmed}:${access}`);
    else {
      for (const key of [...this.userTagBreakpoints.keys()]) {
        if (key.startsWith(`${trimmed}:`)) this.userTagBreakpoints.delete(key);
      }
    }
    this._onDidChangeTagBreakpoints.fire();
    this.syncBreakpoints();
  }

  tagBreakpoints(): Array<{ path: string; access?: "read" | "write" | "change" }> {
    const byKey = new Map<string, { path: string; access?: "read" | "write" | "change" }>();
    for (const { path, access } of this.userTagBreakpoints.values()) byKey.set(`${path}:${access ?? ""}`, { path, access });
    for (const breakpoint of vscode.debug.breakpoints) {
      if (!(breakpoint instanceof vscode.FunctionBreakpoint) || !breakpoint.enabled) continue;
      const parsed = functionTagBreakpoint(breakpoint);
      if (parsed) byKey.set(`${parsed.path}:${parsed.access}`, parsed);
    }
    return [...byKey.values()];
  }

  syncBreakpoints(): void {
    const byInstructionId = new Map(
      this.adapterBreakpoints
        .filter(
          (breakpoint): breakpoint is Extract<RuntimeBreakpoint, { kind: "instruction" }> =>
            breakpoint.kind === "instruction" && breakpoint.instructionId.length > 0,
        )
        .map((breakpoint) => [breakpoint.instructionId, breakpoint]),
    );
    const byTag = new Map(
      this.adapterBreakpoints
        .filter(
          (breakpoint): breakpoint is Extract<RuntimeBreakpoint, { kind: "tag" }> =>
            breakpoint.kind === "tag" && breakpoint.path.length > 0,
        )
        .map((breakpoint) => [`${breakpoint.path}:${breakpoint.access ?? ""}`, breakpoint]),
    );
    for (const breakpoint of vscode.debug.breakpoints
      .filter(
        (breakpoint): breakpoint is vscode.SourceBreakpoint =>
          breakpoint instanceof vscode.SourceBreakpoint &&
          breakpoint.enabled &&
          breakpoint.location.uri.scheme === plcLadderScheme,
      )
      .map((breakpoint) => ({
        kind: "instruction" as const,
        instructionId: instructionIdFromLadderUri(breakpoint.location.uri),
        condition: breakpoint.condition,
        hitCondition: breakpoint.hitCondition,
        logMessage: breakpoint.logMessage,
      }))
      .filter((breakpoint) => breakpoint.instructionId.length > 0)) {
      byInstructionId.set(breakpoint.instructionId, breakpoint);
    }
    for (const instructionId of webviewInstructionBreakpointIds()) {
      byInstructionId.set(instructionId, { kind: "instruction", instructionId });
    }
    for (const breakpoint of vscode.debug.breakpoints) {
      if (!(breakpoint instanceof vscode.FunctionBreakpoint) || !breakpoint.enabled) continue;
      const parsed = functionTagBreakpoint(breakpoint);
      if (parsed) byTag.set(`${parsed.path}:${parsed.access}`, { kind: "tag", ...parsed });
    }
    for (const breakpoint of this.userTagBreakpoints.values()) {
      byTag.set(`${breakpoint.path}:${breakpoint.access ?? ""}`, breakpoint);
    }
    const breakpoints = [...byInstructionId.values(), ...byTag.values()];

    if (this.activeMode === "embeddedWorker") this.embedded.setBreakpoints(breakpoints);
    else if (this.activeMode === "externalJsonRpc") void this.external.setBreakpoints(breakpoints);
  }

  private forwardEvent(event: RuntimeEvent): void {
    if (event.type !== "scan") log(this.channels.runtime, runtimeEventToOutput(event));
    this._onDidEvent.fire(event);
  }
}

function instructionIdFromLadderUri(uri: vscode.Uri): string {
  return parseVirtualLadderUri(uri)?.instructionId ?? "";
}

function tagBreakpointFunctionName(path: string, access: "read" | "write" | "change"): string {
  return `PLC tag ${access}: ${path}`;
}

function functionTagBreakpoint(
  breakpoint: vscode.FunctionBreakpoint,
): { path: string; access: "read" | "write" | "change" } | undefined {
  const match = /^PLC tag (read|write|change):\s*(.+)$/i.exec(breakpoint.functionName.trim());
  if (!match) return undefined;
  return { access: match[1].toLowerCase() as "read" | "write" | "change", path: match[2].trim() };
}

export function instructionIdFromLadderSourceUri(uri: vscode.Uri): string {
  return instructionIdFromLadderUri(uri);
}
