import * as vscode from "vscode";
import type { ProgramSource } from "../bridge/l5xToProgramSource";
import type { RuntimeBreakpoint, RuntimeStepMode } from "./debugProtocol";
import type { RuntimeCapabilities } from "./runtimeCapabilities";
import { minimalRuntimeCapabilities } from "./runtimeCapabilities";
import type { RuntimeEvent } from "./runtimeEventMapper";

interface RuntimeRpcMessage {
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export class ExternalRuntimeClient implements vscode.Disposable {
  private socket: WebSocket | undefined;
  private nextId = 1;
  private pendingStepMode: RuntimeStepMode | undefined;
  private stopToken = 0;
  private breakpointSync = Promise.resolve();
  private breakpointSyncVersion = 0;
  private readonly pending = new Map<
    number | string,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  private readonly breakpointIds: string[] = [];
  private readonly _onDidEvent = new vscode.EventEmitter<RuntimeEvent>();
  readonly onDidEvent = this._onDidEvent.event;
  capabilities: RuntimeCapabilities = minimalRuntimeCapabilities;

  async connect(url: string): Promise<void> {
    await this.disconnect();
    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(url);
      this.socket = socket;
      socket.onopen = () => {
        this._onDidEvent.fire({ type: "started", message: `Connected to ${url}` });
        resolve();
      };
      socket.onmessage = (event) => this.handleMessage(String(event.data));
      socket.onerror = () => {
        const error = new Error(`External runtime error at ${url}`);
        this._onDidEvent.fire({ type: "fault", message: error.message });
        if (socket.readyState !== WebSocket.OPEN) reject(error);
      };
      socket.onclose = () => {
        this._onDidEvent.fire({ type: "stopped", message: `Disconnected from ${url}` });
      };
    });
  }

  loadProgram(source: ProgramSource): Promise<unknown> {
    return this.request("engine.loadProgram", { source });
  }

  run(intervalMs: number): Promise<unknown> {
    return this.request("engine.run", { intervalMs });
  }

  async pause(): Promise<void> {
    this.pendingStepMode = "instruction";
    this.stopToken++;
    await this.request("debug.step", { mode: "instruction" });
  }

  async continue(): Promise<void> {
    this.pendingStepMode = undefined;
    const continueStopToken = this.stopToken;
    await this.request("engine.resume");
    if (this.stopToken !== continueStopToken) return;
    this._onDidEvent.fire({ type: "started", message: "Runtime continued" });
  }

  async stepScan(): Promise<void> {
    this.pendingStepMode = "scan";
    this.stopToken++;
    await this.request("debug.step", { mode: "scan" });
  }

  async step(mode: RuntimeStepMode): Promise<void> {
    this.pendingStepMode = mode;
    this.stopToken++;
    await this.request("debug.step", { mode });
  }

  setBreakpoints(breakpoints: RuntimeBreakpoint[]): Promise<void> {
    const version = ++this.breakpointSyncVersion;
    this.breakpointSync = this.breakpointSync
      .catch(() => undefined)
      .then(() => this.replaceBreakpoints(breakpoints, version));
    return this.breakpointSync;
  }

  private async replaceBreakpoints(
    breakpoints: RuntimeBreakpoint[],
    version: number,
  ): Promise<void> {
    while (this.breakpointIds.length > 0) {
      const id = this.breakpointIds.pop();
      if (id) await this.request("debug.breakpoints.remove", { id });
    }
    if (version !== this.breakpointSyncVersion) return;
    for (const breakpoint of breakpoints) {
      if (version !== this.breakpointSyncVersion) return;
      const added = await this.request(
        "debug.breakpoints.add",
        breakpointInputForRuntime(breakpoint),
      );
      if (version !== this.breakpointSyncVersion) {
        if (isBreakpoint(added)) await this.request("debug.breakpoints.remove", { id: added.id });
        return;
      }
      if (isBreakpoint(added)) this.breakpointIds.push(added.id);
    }
    if (version !== this.breakpointSyncVersion) return;
    this._onDidEvent.fire({
      type: "message",
      message: `Synced ${breakpoints.length} external instruction breakpoint${breakpoints.length === 1 ? "" : "s"}`,
    });
  }

  snapshot(): Promise<unknown> {
    return this.request("engine.snapshot");
  }

  readTag(path: string): Promise<unknown> {
    return this.request("tags.read", { path });
  }

  async writeTag(path: string, value: unknown): Promise<void> {
    await this.request("tags.write", { path, value });
  }

  async stopRuntime(reason = "Stopped from VS Code"): Promise<void> {
    if (!this.isConnected()) return;
    this.pendingStepMode = undefined;
    this.stopToken++;
    try {
      await this.request("debug.continue");
    } catch {
      // The runtime may not be paused; stop still needs to run.
    }
    await this.request("engine.stop", { reason });
  }

  async disconnect(): Promise<void> {
    for (const pending of this.pending.values())
      pending.reject(new Error("External runtime disconnected"));
    this.pending.clear();
    this.breakpointIds.splice(0);
    this.socket?.close();
    this.socket = undefined;
  }

  dispose(): void {
    void this.disconnect();
    this._onDidEvent.dispose();
  }

  private request(method: string, params?: unknown): Promise<unknown> {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN)
      return Promise.reject(new Error("External runtime is not connected."));
    const id = this.nextId++;
    const message: RuntimeRpcMessage = { id, method, params };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      socket.send(JSON.stringify(message));
    });
  }

  private handleMessage(raw: string): void {
    let message: RuntimeRpcMessage;
    try {
      message = JSON.parse(raw) as RuntimeRpcMessage;
    } catch {
      this._onDidEvent.fire({ type: "message", message: raw });
      return;
    }
    if (message.id !== undefined && this.pending.has(message.id)) {
      const pending = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) pending?.reject(new Error(message.error.message));
      else pending?.resolve(message.result);
      return;
    }
    const event = runtimeEventFromRpc(message, this.pendingStepMode);
    if (event) {
      if (event.type === "paused" || event.type === "fault" || event.type === "stopped") {
        this.pendingStepMode = undefined;
        this.stopToken++;
      }
      this._onDidEvent.fire(event);
    }
  }

  private isConnected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN;
  }
}

function breakpointInputForRuntime(breakpoint: RuntimeBreakpoint): unknown {
  if (breakpoint.kind === "instruction")
    return { kind: "instruction", instructionId: breakpoint.instructionId };
  return { kind: "tag", path: breakpoint.path, access: breakpoint.access };
}

function isBreakpoint(value: unknown): value is { id: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { id?: unknown }).id === "string"
  );
}

function runtimeEventFromRpc(
  message: RuntimeRpcMessage,
  pendingStepMode: RuntimeStepMode | undefined,
): RuntimeEvent | undefined {
  if (message.method !== "runtime.event" || !isDebugEvent(message.params)) {
    if (message.method) return { type: "message", message: JSON.stringify(message) };
    return undefined;
  }
  const debugEvent = message.params;
  const sourceRef = debugEvent.stack?.at(-1)?.id;
  if (debugEvent.name === "breakpoint:hit")
    return { type: "paused", message: "breakpoint:hit", sourceRef, debugEvent };
  if (pendingStepMode && eventMatchesStepMode(debugEvent, pendingStepMode))
    return {
      type: "paused",
      message: `Step ${debugEvent.name}`,
      sourceRef,
      debugEvent,
    };
  if (debugEvent.name === "fault:raise") {
    const fault = debugEvent.payload as { message?: string; code?: string } | undefined;
    return {
      type: "fault",
      message: fault?.message ?? fault?.code ?? "PLC fault",
      sourceRef,
      debugEvent,
    };
  }
  if (debugEvent.name === "instruction:error" || debugEvent.name === "fb:error")
    return { type: "message", message: debugEvent.name, sourceRef, debugEvent };
  return undefined;
}

function isDebugEvent(value: unknown): value is NonNullable<RuntimeEvent["debugEvent"]> & {
  name: string;
  scanNumber: number;
} {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { name?: unknown }).name === "string" &&
    typeof (value as { scanNumber?: unknown }).scanNumber === "number"
  );
}

function eventMatchesStepMode(event: { name?: string }, mode: RuntimeStepMode): boolean {
  if (mode === "instruction") return event.name === "instruction:before";
  if (mode === "scan") return event.name === "scan:start" || event.name === "scan:end";
  if (mode === "task") return event.name === "task:start";
  if (mode === "program") return event.name === "program:start";
  if (mode === "routine") return event.name === "routine:start";
  if (mode === "network") return event.name === "network:start";
  if (mode === "rung") return event.name === "rung:start";
  if (mode === "into-fb" || mode === "into-aoi")
    return event.name === "fb:before" || event.name === "instruction:before";
  if (mode === "over-fb" || mode === "over-aoi") return event.name === "fb:after";
  return false;
}
