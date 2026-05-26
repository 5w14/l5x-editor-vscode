import * as vscode from "vscode";
import { buildVirtualLadderRoutineUri, buildVirtualLadderUri } from "../bridge/sourceMap";
import type { PlcL5xDocument } from "../documents/l5xCustomDocument";
import type { RoutineNode, RungNode } from "../documents/l5xSerializer";

export function createVirtualLadderSource(
  document: PlcL5xDocument,
  routine: RoutineNode,
  rung: RungNode,
  instructionId?: string,
): vscode.Uri {
  return buildVirtualLadderUri(document.uri, document.model, routine, rung, instructionId);
}

export function createVirtualLadderRoutineSource(
  document: PlcL5xDocument,
  routine: RoutineNode,
): vscode.Uri {
  return buildVirtualLadderRoutineUri(document.uri, document.model, routine);
}
