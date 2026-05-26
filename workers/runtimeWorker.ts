import { createPlcEngine } from "@plc-emulation/core";
import { parentPort } from "node:worker_threads";
import type { ProgramSource } from "../src/bridge/l5xToProgramSource";
import type { RuntimeBreakpoint } from "../src/runtime/debugProtocol";

type StepMode =
  | "scan"
  | "task"
  | "program"
  | "routine"
  | "network"
  | "rung"
  | "instruction"
  | "into-fb"
  | "over-fb"
  | "into-aoi"
  | "over-aoi";

interface WorkerRequest {
  id: number;
  method:
    | "start"
    | "pause"
    | "continue"
    | "step"
    | "stepScan"
    | "setBreakpoints"
    | "snapshot"
    | "readTag"
    | "writeTag"
    | "stop";
  params?: {
    program?: ProgramSource;
    scanIntervalMs?: number;
    breakpoints?: RuntimeBreakpoint[];
    path?: string;
    value?: unknown;
    mode?: StepMode;
  };
}

const debugEvents = [
  "scan:start",
  "scan:end",
  "task:start",
  "task:end",
  "program:start",
  "program:end",
  "pou:start",
  "pou:end",
  "routine:start",
  "routine:end",
  "network:start",
  "network:end",
  "rung:start",
  "rung:end",
  "instruction:before",
  "instruction:after",
  "instruction:error",
  "fb:before",
  "fb:after",
  "fb:error",
  "tag:read",
  "tag:write",
  "tag:change",
  "breakpoint:hit",
  "fault:raise",
  "fault:clear",
  "trace:emit",
] as const;

let timer: NodeJS.Timeout | undefined;
let scanInFlight = false;
let engine = createPlcEngine();
let debugUnsubscribers: Array<() => void> = [];
let activeBreakpointIds: string[] = [];
let breakpointMetadataByRuntimeId = new Map<string, RuntimeBreakpoint>();
let breakpointHitCounts = new Map<string, number>();
let runLoopActive = false;
let pendingStepMode: StepMode | undefined;
let queuedStepStopToken = 0;
let suppressRuntimeEvents = false;
let stopToken = 0;

parentPort?.on("message", (request: WorkerRequest) => {
  void handleRequest(request).catch((error) => {
    post({
      type: "response",
      id: request.id,
      error: error instanceof Error ? error.message : "Runtime worker error",
    });
  });
});

async function handleRequest(request: WorkerRequest): Promise<void> {
  switch (request.method) {
    case "start":
      if (!request.params?.program) throw new Error("Runtime worker start requires a program.");
      await start(request.params.program, request.params.scanIntervalMs ?? 50);
      break;
    case "pause":
      runLoopActive = false;
      stopToken++;
      pendingStepMode = undefined;
      engine.pause("Paused from VS Code");
      post({ type: "paused", message: "Runtime paused" });
      break;
    case "continue":
      runLoopActive = true;
      pendingStepMode = undefined;
      const continueStopToken = stopToken;
      engine.resume();
      if (stopToken !== continueStopToken || !runLoopActive) break;
      post({ type: "started", message: "Runtime continued" });
      break;
    case "step":
      pendingStepMode = request.params?.mode ?? "instruction";
      runLoopActive = false;
      stopToken++;
      await engine.debugger.step(pendingStepMode);
      if (!scanInFlight) void tick();
      break;
    case "stepScan":
      pendingStepMode = "scan";
      runLoopActive = false;
      stopToken++;
      await engine.debugger.step(pendingStepMode);
      if (!scanInFlight) void tick();
      break;
    case "setBreakpoints":
      setBreakpoints(request.params?.breakpoints ?? []);
      break;
    case "snapshot":
      post({ type: "response", id: request.id, result: engine.snapshot() });
      break;
    case "readTag":
      post({
        type: "response",
        id: request.id,
        result: evaluateTagRead(request.params?.path ?? ""),
      });
      break;
    case "writeTag":
      evaluateTagWrite(request.params?.path ?? "", request.params?.value);
      post({ type: "response", id: request.id, result: true });
      break;
    case "stop":
      stopTimer();
      runLoopActive = false;
      stopToken++;
      pendingStepMode = undefined;
      engine.stop("Stopped from VS Code");
      post({ type: "stopped", message: "Runtime stopped" });
      break;
  }
}

async function start(program: ProgramSource, scanIntervalMs: number): Promise<void> {
  stopTimer();
  disposeDebugListeners();
  engine = createPlcEngine();
  attachDebugListeners();
  activeBreakpointIds = [];
  breakpointMetadataByRuntimeId = new Map();
  breakpointHitCounts = new Map();
  pendingStepMode = undefined;
  queuedStepStopToken = 0;
  stopToken = 0;
  await engine.loadProgram(program);
  await engine.prescan();
  engine.resume();
  runLoopActive = true;
  startTimer(scanIntervalMs);
  post({ type: "started", message: `Loaded ${program.name}` });
}

function setBreakpoints(breakpoints: RuntimeBreakpoint[]): void {
  for (const id of activeBreakpointIds) engine.debugger.removeBreakpoint(id);
  breakpointMetadataByRuntimeId = new Map();
  const breakpointKeys = new Set(breakpoints.map((breakpoint) => breakpointKey(breakpoint)));
  for (const key of breakpointHitCounts.keys()) {
    if (!breakpointKeys.has(key)) breakpointHitCounts.delete(key);
  }
  activeBreakpointIds = breakpoints.map((breakpoint) => {
    const added = engine.debugger.addBreakpoint(breakpointInputForEngine(breakpoint));
    breakpointMetadataByRuntimeId.set(added.id, breakpoint);
    return added.id;
  });
  post({
    type: "message",
    message: `Loaded ${activeBreakpointIds.length} breakpoint${activeBreakpointIds.length === 1 ? "" : "s"}`,
  });
}

function startTimer(intervalMs: number): void {
  stopTimer();
  timer = setInterval(() => {
    if (runLoopActive) void tick();
  }, intervalMs);
}

function stopTimer(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = undefined;
}

async function tick(): Promise<void> {
  if (scanInFlight) return;
  scanInFlight = true;
  try {
    const result = await engine.scan();
    post({ type: "scan", scan: result.scanNumber, message: `Scan ${result.scanNumber}` });
  } finally {
    scanInFlight = false;
  }
}

function attachDebugListeners(): void {
  debugUnsubscribers = debugEvents.map((name) =>
    engine.debugger.on(name, (event) => {
      if (suppressRuntimeEvents) return;
      if (event.name === "breakpoint:hit" && !handleBreakpointHit(event)) return;
      if (event.name !== "breakpoint:hit" && queueStepStopIfNeeded(event)) return;
      if (event.name === "fault:raise") {
        runLoopActive = false;
        stopToken++;
        pendingStepMode = undefined;
      }
      post({
        type: event.name === "breakpoint:hit" ? "paused" : "message",
        message: event.name,
        sourceRef: event.stack?.at(-1)?.id,
        debugEvent: event,
      });
    }),
  );
}

function evaluateTagRead(path: string): unknown {
  const snapshot = engine.snapshot();
  suppressRuntimeEvents = true;
  try {
    return engine.tags.get(path);
  } catch (error) {
    engine.restore(snapshot);
    throw error;
  } finally {
    suppressRuntimeEvents = false;
  }
}

function evaluateTagWrite(path: string, value: unknown): void {
  const snapshot = engine.snapshot();
  suppressRuntimeEvents = true;
  try {
    engine.tags.set(path, value);
  } catch (error) {
    engine.restore(snapshot);
    throw error;
  } finally {
    suppressRuntimeEvents = false;
  }
}

function breakpointInputForEngine(breakpoint: RuntimeBreakpoint) {
  if (breakpoint.kind === "instruction")
    return { kind: "instruction" as const, instructionId: breakpoint.instructionId };
  return { kind: "tag" as const, path: breakpoint.path, access: breakpoint.access };
}

function handleBreakpointHit(event: { payload?: unknown }): boolean {
  const stepMode = pendingStepMode;
  if (stepMode && originalBreakpointEventMatchesStep(event, stepMode)) {
    pendingStepMode = undefined;
    queuedStepStopToken++;
    runLoopActive = false;
    stopToken++;
    return true;
  }

  const runtimeBreakpoint = (event.payload as { breakpoint?: { id?: string } } | undefined)
    ?.breakpoint;
  const breakpoint = runtimeBreakpoint?.id
    ? breakpointMetadataByRuntimeId.get(runtimeBreakpoint.id)
    : undefined;
  if (!breakpoint) return true;
  const key = breakpointKey(breakpoint);
  const hitCount = (breakpointHitCounts.get(key) ?? 0) + 1;
  breakpointHitCounts.set(key, hitCount);
  if (!hitConditionMatches(breakpoint.hitCondition, hitCount)) {
    setImmediate(() => void engine.debugger.continue());
    return false;
  }
  if (!conditionMatches(breakpoint.condition)) {
    setImmediate(() => void engine.debugger.continue());
    return false;
  }
  if (breakpoint.logMessage) {
    post({ type: "message", message: interpolateLogMessage(breakpoint.logMessage) });
    setImmediate(() => void engine.debugger.continue());
    return false;
  }
  runLoopActive = false;
  stopToken++;
  return true;
}

function queueStepStopIfNeeded(event: {
  name?: string;
  stack?: unknown;
  payload?: unknown;
}): boolean {
  const stepMode = pendingStepMode;
  if (!stepMode || !eventMatchesStepMode(event, stepMode)) return false;
  const token = ++queuedStepStopToken;
  const pausedEvent = event;
  pendingStepMode = undefined;
  runLoopActive = false;
  stopToken++;
  setImmediate(() => {
    if (queuedStepStopToken !== token) return;
    post({
      type: "paused",
      message: `Step ${pausedEvent.name ?? stepMode}`,
      sourceRef: Array.isArray(pausedEvent.stack)
        ? (pausedEvent.stack.at(-1) as { id?: string } | undefined)?.id
        : undefined,
      debugEvent: pausedEvent,
    });
  });
  return true;
}

function originalBreakpointEventMatchesStep(event: { payload?: unknown }, mode: StepMode): boolean {
  const original = (event.payload as { event?: { name?: string; payload?: unknown } } | undefined)
    ?.event;
  return Boolean(original && eventMatchesStepMode(original, mode));
}

function eventMatchesStepMode(event: { name?: string }, mode: StepMode): boolean {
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

function breakpointKey(breakpoint: RuntimeBreakpoint): string {
  if (breakpoint.kind === "instruction") return `instruction:${breakpoint.instructionId}`;
  return `tag:${breakpoint.path}:${breakpoint.access ?? ""}`;
}

function conditionMatches(condition: string | undefined): boolean {
  if (!condition?.trim()) return true;
  const trimmed = condition.trim();
  const comparison = /^(.+?)\s*(===|==|!==|!=|>=|<=|>|<)\s*(.+)$/.exec(trimmed);
  if (!comparison) return Boolean(readConditionOperand(trimmed));
  const left = readConditionOperand(comparison[1]?.trim() ?? "");
  const right = parseLiteral(comparison[3]?.trim() ?? "");
  switch (comparison[2]) {
    case "===":
    case "==":
      return left == right;
    case "!==":
    case "!=":
      return left != right;
    case ">=":
      return Number(left) >= Number(right);
    case "<=":
      return Number(left) <= Number(right);
    case ">":
      return Number(left) > Number(right);
    case "<":
      return Number(left) < Number(right);
    default:
      return true;
  }
}

function hitConditionMatches(condition: string | undefined, hitCount: number): boolean {
  if (!condition?.trim()) return true;
  const trimmed = condition.trim();
  const comparison = /^(>=|<=|==|=|>|<|%)?\s*(\d+)$/.exec(trimmed);
  if (!comparison) return true;
  const value = Number(comparison[2]);
  switch (comparison[1] ?? ">=") {
    case "%":
      return value > 0 && hitCount % value === 0;
    case ">":
      return hitCount > value;
    case ">=":
      return hitCount >= value;
    case "<":
      return hitCount < value;
    case "<=":
      return hitCount <= value;
    case "=":
    case "==":
      return hitCount === value;
    default:
      return true;
  }
}

function readConditionOperand(value: string): unknown {
  if (!value) return undefined;
  const literal = parseLiteral(value);
  if (literal !== value) return literal;
  try {
    return engine.tags.get(value);
  } catch {
    return undefined;
  }
}

function parseLiteral(value: string): unknown {
  if (/^true$/i.test(value)) return true;
  if (/^false$/i.test(value)) return false;
  if (/^null$/i.test(value)) return null;
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  const quoted = /^["'](.*)["']$/.exec(value);
  return quoted?.[1] ?? value;
}

function interpolateLogMessage(message: string): string {
  return message.replace(/\{([^}]+)\}/g, (_match, path: string) => {
    try {
      return String(engine.tags.get(path.trim()));
    } catch {
      return "";
    }
  });
}

function disposeDebugListeners(): void {
  for (const unsubscribe of debugUnsubscribers) unsubscribe();
  debugUnsubscribers = [];
}

function post(message: unknown): void {
  parentPort?.postMessage(message);
}
