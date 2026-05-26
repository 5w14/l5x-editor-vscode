import * as vscode from "vscode";

export interface InstructionBreakpoint {
  instructionId: string;
  enabled: boolean;
}

export class BreakpointStore implements vscode.Disposable {
  private readonly breakpoints = new Map<string, InstructionBreakpoint>();
  private readonly disposable: vscode.Disposable;

  constructor() {
    this.disposable = vscode.debug.onDidChangeBreakpoints((event) => {
      for (const breakpoint of event.removed) {
        if (breakpoint instanceof vscode.SourceBreakpoint)
          this.breakpoints.delete(breakpoint.location.uri.toString());
      }
    });
  }

  toggle(instructionId: string): boolean {
    const current = this.breakpoints.get(instructionId);
    const next = { instructionId, enabled: !(current?.enabled ?? false) };
    this.breakpoints.set(instructionId, next);
    return next.enabled;
  }

  dispose(): void {
    this.disposable.dispose();
  }
}
