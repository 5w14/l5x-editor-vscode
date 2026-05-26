import * as path from "node:path";
import { Worker } from "node:worker_threads";
import * as vscode from "vscode";
import type { ProgramSource } from "../bridge/l5xToProgramSource";
import type { RuntimeBreakpoint, RuntimeStepMode } from "./debugProtocol";
import type { RuntimeEvent } from "./runtimeEventMapper";

export class EmbeddedWorkerRuntime implements vscode.Disposable {
  private worker: Worker | undefined;
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  private readonly _onDidEvent = new vscode.EventEmitter<RuntimeEvent>();
  readonly onDidEvent = this._onDidEvent.event;

  constructor(private readonly extensionPath: string) {}

  async start(program: ProgramSource, scanIntervalMs: number): Promise<void> {
    await this.stop();
    this.worker = new Worker(path.join(this.extensionPath, "out", "workers", "runtimeWorker.cjs"));
    this.worker.on("message", (message: RuntimeEvent | WorkerResponse) =>
      this.handleMessage(message),
    );
    this.worker.on("error", (error) => {
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
      this._onDidEvent.fire({ type: "fault", message: error.message });
    });
    this.worker.postMessage({
      id: this.nextId++,
      method: "start",
      params: { program, scanIntervalMs },
    });
  }

  pause(): void {
    this.worker?.postMessage({ id: this.nextId++, method: "pause" });
  }

  continue(): void {
    this.worker?.postMessage({ id: this.nextId++, method: "continue" });
  }

  stepScan(): void {
    this.worker?.postMessage({ id: this.nextId++, method: "stepScan" });
  }

  step(mode: RuntimeStepMode): void {
    this.worker?.postMessage({ id: this.nextId++, method: "step", params: { mode } });
  }

  setBreakpoints(breakpoints: RuntimeBreakpoint[]): void {
    this.worker?.postMessage({
      id: this.nextId++,
      method: "setBreakpoints",
      params: { breakpoints },
    });
  }

  snapshot(): Promise<unknown> {
    return this.request("snapshot");
  }

  readTag(path: string): Promise<unknown> {
    return this.request("readTag", { path });
  }

  writeTag(path: string, value: unknown): Promise<unknown> {
    return this.request("writeTag", { path, value });
  }

  async stop(): Promise<void> {
    if (!this.worker) return;
    const worker = this.worker;
    this.worker = undefined;
    worker.postMessage({ id: this.nextId++, method: "stop" });
    await worker.terminate();
    for (const pending of this.pending.values())
      pending.reject(new Error("Embedded runtime stopped"));
    this.pending.clear();
    this._onDidEvent.fire({ type: "stopped" });
  }

  dispose(): void {
    void this.stop();
    this._onDidEvent.dispose();
  }

  private request(method: string, params?: unknown): Promise<unknown> {
    const worker = this.worker;
    if (!worker) return Promise.reject(new Error("Embedded runtime is not running."));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ id, method, params });
    });
  }

  private handleMessage(message: RuntimeEvent | WorkerResponse): void {
    if (isWorkerResponse(message)) {
      const pending = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) pending?.reject(new Error(message.error));
      else pending?.resolve(message.result);
      return;
    }
    this._onDidEvent.fire(message);
  }
}

interface WorkerResponse {
  type: "response";
  id: number;
  result?: unknown;
  error?: string;
}

function isWorkerResponse(message: unknown): message is WorkerResponse {
  return (
    typeof message === "object" &&
    message !== null &&
    (message as { type?: unknown }).type === "response" &&
    typeof (message as { id?: unknown }).id === "number"
  );
}
