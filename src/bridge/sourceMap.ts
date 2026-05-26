import * as crypto from "node:crypto";
import * as vscode from "vscode";
import { plcLadderScheme } from "../documents/virtualDocuments";
import type { ParsedL5xDocument, RoutineNode, RungNode } from "../documents/l5xSerializer";
import { stableId } from "../documents/l5xSerializer";

export interface PlcSourceRef {
  uri: string;
  kind: "document" | "routine" | "rung" | "instruction" | "tag";
  id: string;
  label?: string;
  range?: {
    startLine: number;
    startCharacter: number;
    endLine: number;
    endCharacter: number;
  };
}

export interface PlcSourceMap {
  instructionToSource: Record<string, PlcSourceRef>;
  sourceToInstruction: Record<string, string[]>;
  rungToRuntime: Record<string, string>;
  tagToRuntime: Record<string, string>;
}

const virtualLadderSourceExtension = ".plcladder";

export function createEmptySourceMap(): PlcSourceMap {
  return {
    instructionToSource: {},
    sourceToInstruction: {},
    rungToRuntime: {},
    tagToRuntime: {},
  };
}

export function buildVirtualLadderUri(
  documentUri: vscode.Uri,
  document: ParsedL5xDocument,
  routine: RoutineNode,
  rung: RungNode,
  instructionId = "rung",
): vscode.Uri {
  const workspaceHash = crypto
    .createHash("sha1")
    .update(vscode.workspace.workspaceFolders?.[0]?.uri.toString() ?? "")
    .digest("hex")
    .slice(0, 10);
  return vscode.Uri.from({
    scheme: plcLadderScheme,
    path: `/${workspaceHash}/${document.id}/${stableId("program", routine.programName ?? "controller")}/${routine.id}/${rung.id}/${instructionId}${virtualLadderSourceExtension}`,
    query: new URLSearchParams({
      document: documentUri.toString(),
      routine: routine.id,
      rung: rung.id,
    }).toString(),
  });
}

export function buildVirtualLadderRoutineUri(
  documentUri: vscode.Uri,
  document: ParsedL5xDocument,
  routine: RoutineNode,
): vscode.Uri {
  const workspaceHash = crypto
    .createHash("sha1")
    .update(vscode.workspace.workspaceFolders?.[0]?.uri.toString() ?? "")
    .digest("hex")
    .slice(0, 10);
  return vscode.Uri.from({
    scheme: plcLadderScheme,
    path: `/${workspaceHash}/${document.id}/${stableId("program", routine.programName ?? "controller")}/${routine.id}/routine${virtualLadderSourceExtension}`,
    query: new URLSearchParams({
      document: documentUri.toString(),
      routine: routine.id,
    }).toString(),
  });
}

export function parseVirtualLadderUri(uri: vscode.Uri):
  | {
      documentUri?: vscode.Uri;
      routineId?: string;
      rungId?: string;
      instructionId?: string;
    }
  | undefined {
  if (uri.scheme !== plcLadderScheme) return undefined;
  const params = new URLSearchParams(uri.query);
  const document = params.get("document") ?? undefined;
  const routineId = params.get("routine") ?? undefined;
  const rungId = params.get("rung") ?? undefined;
  const segments = uri.path.split("/").filter(Boolean);
  const rawInstructionId = segments.at(-1) ?? "";
  const instructionId = rawInstructionId.endsWith(virtualLadderSourceExtension)
    ? rawInstructionId.slice(0, -virtualLadderSourceExtension.length)
    : rawInstructionId;
  const fallbackRoutineId = segments.length >= 6 ? segments.at(-3) : segments.at(-2);
  return {
    documentUri: document ? vscode.Uri.parse(document) : undefined,
    routineId: routineId ?? fallbackRoutineId,
    rungId: rungId ?? (segments.length >= 6 ? segments.at(-2) : undefined),
    instructionId: instructionId ? decodeURIComponent(instructionId) : undefined,
  };
}
