import { spawn, type ChildProcessByStdio } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import * as vscode from "vscode";
import type { ProgramSource } from "../bridge/l5xToProgramSource";
import type { RuntimeBreakpoint, RuntimeStepMode } from "./debugProtocol";
import { ExternalRuntimeClient } from "./externalRuntimeClient";
import type { RuntimeEvent } from "./runtimeEventMapper";

export class EmbeddedServerRuntime implements vscode.Disposable {
  private child: ChildProcessByStdio<null, Readable, Readable> | undefined;
  private programPath: string | undefined;
  private client: ExternalRuntimeClient | undefined;
  private clientSubscription: vscode.Disposable | undefined;
  private readonly _onDidEvent = new vscode.EventEmitter<RuntimeEvent>();
  readonly onDidEvent = this._onDidEvent.event;

  constructor(private readonly extensionPath: string) {}

  async start(program: ProgramSource, scanIntervalMs: number, eipPort?: number, eipDebug = false): Promise<void> {
    await this.stop();
    this.programPath = await this.writeProgramFile(program);
    const cliPath = await this.findCliPath();
    const args = [
      cliPath,
      "serve",
      "--program",
      this.programPath,
      "--host",
      "127.0.0.1",
      "--port",
      "0",
    ];
    if (eipPort !== undefined && eipPort !== null) {
      args.push("--eip-port", String(eipPort));
      if (eipDebug) args.push("--eip-debug", "true");
    }
    const child = spawn(bunCommand(), args, {
        cwd: this.extensionPath,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    this.child = child;
    child.on("error", (error) => this._onDidEvent.fire({ type: "fault", message: error.message }));
    child.on("exit", (code, signal) => {
      this._onDidEvent.fire({
        type: "stopped",
        message: `Embedded PLC server exited${code === null ? "" : ` with code ${code}`}${
          signal ? ` (${signal})` : ""
        }`,
      });
    });

    const { url, eipUrl } = await waitForServerUrl(child);
    child.stdout.on("data", (chunk: Buffer) => {
      const message = chunk.toString("utf8").trim();
      if (message) this._onDidEvent.fire({ type: "message", message });
    });
    child.stderr.on("data", (chunk: Buffer) => {
      const message = chunk.toString("utf8").trim();
      if (message) this._onDidEvent.fire({ type: "fault", message });
    });
    const wsUrl = url.replace(/^http:/, "ws:").replace(/^https:/, "wss:");
    const client = new ExternalRuntimeClient();
    this.client = client;
    this.clientSubscription = client.onDidEvent((event) => this._onDidEvent.fire(event));
    await client.connect(wsUrl);
    await client.run(scanIntervalMs);
    this._onDidEvent.fire({
      type: "started",
      message: `Embedded PLC server running at ${wsUrl}${eipUrl ? `, CIP exposed at ${eipUrl}` : ""}`,
    });
  }

  pause(): void {
    this.runControl(() => this.client?.pause());
  }

  continue(): void {
    this.runControl(() => this.client?.continue());
  }

  stepScan(): void {
    this.runControl(() => this.client?.stepScan());
  }

  step(mode: RuntimeStepMode): void {
    this.runControl(() => this.client?.step(mode));
  }

  setBreakpoints(breakpoints: RuntimeBreakpoint[]): void {
    this.runControl(() => this.client?.setBreakpoints(breakpoints));
  }

  snapshot(): Promise<unknown> {
    return (
      this.client?.snapshot() ?? Promise.reject(new Error("Embedded PLC server is not running."))
    );
  }

  readTag(path: string): Promise<unknown> {
    return (
      this.client?.readTag(path) ?? Promise.reject(new Error("Embedded PLC server is not running."))
    );
  }

  writeTag(path: string, value: unknown): Promise<unknown> {
    return (
      this.client?.writeTag(path, value) ??
      Promise.reject(new Error("Embedded PLC server is not running."))
    );
  }

  async stop(): Promise<void> {
    const child = this.child;
    const client = this.client;
    const programPath = this.programPath;
    this.child = undefined;
    this.client = undefined;
    this.programPath = undefined;
    this.clientSubscription?.dispose();
    this.clientSubscription = undefined;
    if (client) {
      try {
        await client.stopRuntime("Stopped from VS Code");
      } catch {
        // The subprocess may already be gone.
      }
      await client.disconnect();
      client.dispose();
    }
    if (child && !child.killed) child.kill("SIGTERM");
    if (programPath) {
      await fs.unlink(programPath).catch(() => undefined);
      await fs.rmdir(path.dirname(programPath)).catch(() => undefined);
    }
  }

  dispose(): void {
    void this.stop();
    this._onDidEvent.dispose();
  }

  private async writeProgramFile(program: ProgramSource): Promise<string> {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "plc-runtime-"));
    const filePath = path.join(directory, `${program.id ?? randomUUID()}.json`);
    await fs.writeFile(filePath, JSON.stringify(program), "utf8");
    return filePath;
  }

  private runControl(action: () => Promise<unknown> | undefined): void {
    void action()?.catch((error) => {
      this._onDidEvent.fire({
        type: "fault",
        message: error instanceof Error ? error.message : String(error),
      });
    });
  }

  private async findCliPath(): Promise<string> {
    for (const candidate of cliPathCandidates(this.extensionPath)) {
      try {
        await fs.access(candidate);
        return candidate;
      } catch {
        // Try the next known development/package layout.
      }
    }
    throw new Error(
      "Could not find @plc-emulation/cli. Install the emulator package or keep ../plc-emulation-engine next to this extension.",
    );
  }
}

function cliPathCandidates(extensionPath: string): string[] {
  return [
    path.join(
      extensionPath,
      "node_modules",
      "@plc-emulation",
      "core",
      "packages",
      "cli",
      "src",
      "index.ts",
    ),
    path.resolve(extensionPath, "..", "plc-emulation-engine", "packages", "cli", "src", "index.ts"),
  ];
}

function bunCommand(): string {
  return process.platform === "win32" ? "bun.exe" : "bun";
}

async function waitForServerUrl(
  child: ChildProcessByStdio<null, Readable, Readable>,
): Promise<{ url: string; eipUrl?: string }> {
  let stdout = "";
  let stderr = "";
  return new Promise<{ url: string; eipUrl?: string }>((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out waiting for embedded PLC server.${stderr ? ` ${stderr}` : ""}`));
    }, 10_000);
    const cleanup = () => {
      clearTimeout(timeout);
      child.stdout.off("data", onStdout);
      child.stderr.off("data", onStderr);
      child.off("exit", onExit);
      child.off("error", onError);
    };
    const onStdout = (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
      const result = parseServerOutput(stdout);
      if (!result.url) return;
      cleanup();
      resolve({ url: result.url, eipUrl: result.eipUrl });
    };
    const onStderr = (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    };
    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      cleanup();
      reject(
        new Error(
          `Embedded PLC server exited before it was ready${code === null ? "" : ` with code ${code}`}${
            signal ? ` (${signal})` : ""
          }.${stderr ? ` ${stderr.trim()}` : ""}`,
        ),
      );
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    child.stdout.on("data", onStdout);
    child.stderr.on("data", onStderr);
    child.once("exit", onExit);
    child.once("error", onError);
  });
}

function parseServerOutput(output: string): { url?: string; eipUrl?: string } {
  // The CLI prints pretty JSON, while EIP debug logging may add arbitrary stdout lines
  // before/after it. Extract complete JSON objects from the accumulated stream instead
  // of assuming one object per line.
  for (const json of jsonObjectsIn(output)) {
    try {
      const parsed = JSON.parse(json) as { url?: unknown; eipUrl?: unknown };
      if (typeof parsed.url === "string") {
        return {
          url: parsed.url,
          eipUrl: typeof parsed.eipUrl === "string" ? parsed.eipUrl : undefined,
        };
      }
    } catch {
      // Not the server-ready JSON object; keep scanning.
    }
  }
  return {};
}

function jsonObjectsIn(output: string): string[] {
  const objects: string[] = [];
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = 0; index < output.length; index += 1) {
    const char = output[index];

    if (start === -1) {
      if (char === "{") {
        start = index;
        depth = 1;
      }
      continue;
    }

    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        objects.push(output.slice(start, index + 1));
        start = -1;
      }
    }
  }

  return objects;
}
