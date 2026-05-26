export type RuntimeStepMode =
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

export interface RuntimeInstructionBreakpoint {
  kind: "instruction";
  instructionId: string;
  condition?: string;
  hitCondition?: string;
  logMessage?: string;
}

export interface RuntimeTagBreakpoint {
  kind: "tag";
  path: string;
  access?: "read" | "write" | "change";
  condition?: string;
  hitCondition?: string;
  logMessage?: string;
}

export type RuntimeBreakpoint = RuntimeInstructionBreakpoint | RuntimeTagBreakpoint;
