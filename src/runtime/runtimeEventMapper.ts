import * as vscode from "vscode";

export interface RuntimeEvent {
  type: "started" | "stopped" | "paused" | "scan" | "fault" | "message";
  message?: string;
  scan?: number;
  sourceRef?: string;
  debugEvent?: {
    name?: string;
    stack?: Array<{ kind?: string; id?: string; name?: string }>;
    payload?: unknown;
  };
}

export function runtimeEventToOutput(event: RuntimeEvent): string {
  if (event.debugEvent?.name === "fault:raise") {
    const fault = event.debugEvent.payload as
      | { code?: string; message?: string; severity?: string; scanNumber?: number }
      | undefined;
    return `fault: ${fault?.code ?? "PLC_FAULT"}${fault?.message ? `: ${fault.message}` : ""}`;
  }
  switch (event.type) {
    case "scan":
      return `scan ${event.scan ?? "?"}`;
    case "fault":
      return `fault: ${event.message ?? "unknown runtime fault"}`;
    default:
      return event.message ?? event.type;
  }
}

export function runtimeEventToDiagnostic(event: RuntimeEvent): vscode.Diagnostic | undefined {
  if (event.type !== "fault") return undefined;
  return new vscode.Diagnostic(
    new vscode.Range(0, 0, 0, 1),
    event.message ?? "Runtime fault",
    vscode.DiagnosticSeverity.Error,
  );
}
