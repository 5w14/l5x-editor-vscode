import * as vscode from "vscode";
import type { PlcSourceMap, PlcSourceRef } from "../bridge/sourceMap";

export class DebugSourceMapper {
  constructor(private readonly sourceMap: PlcSourceMap | undefined) {}

  toLocation(instructionId: string): vscode.Location | undefined {
    const ref = this.sourceMap?.instructionToSource[instructionId];
    if (!ref) return undefined;
    return sourceRefToLocation(ref);
  }
}

function sourceRefToLocation(ref: PlcSourceRef): vscode.Location {
  const range = ref.range
    ? new vscode.Range(
        ref.range.startLine,
        ref.range.startCharacter,
        ref.range.endLine,
        ref.range.endCharacter,
      )
    : new vscode.Range(0, 0, 0, 1);
  return new vscode.Location(vscode.Uri.parse(ref.uri), range);
}
