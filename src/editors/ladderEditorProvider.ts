import * as vscode from "vscode";
import { parseRungInstructions } from "../bridge/rungInstructions";
import {
  createRoutineRungsTransaction,
  createRungTextsTransaction,
  createRungTextTransaction,
} from "../documents/editTransactions";
import type { PlcL5xDocument } from "../documents/l5xCustomDocument";
import type { RoutineNode } from "../documents/l5xSerializer";
import { plcStructuredTextScheme } from "../documents/virtualDocuments";
import {
  createVirtualLadderRoutineSource,
  createVirtualLadderSource,
} from "../debug/virtualLadderSources";
import {
  configurePlcWebview,
  plcWebviewHtml,
  postPlcDocument,
  refreshPlcDocumentWebviews,
  registerPlcDocumentWebviewPanel,
  toggleWebviewInstructionBreakpoint,
} from "./plcWebview";

const ladderSourceEditorViewType = "plc.ladderSource";

export interface LadderRoutineWebviewHost {
  onDidEdit?(label: string): void;
}

export class LadderEditorProvider {
  constructor(private readonly context: vscode.ExtensionContext) {}

  async open(document: PlcL5xDocument, routine: RoutineNode | undefined): Promise<void> {
    const selectedRoutine = routine ?? document.model.routines.all[0];
    if (!selectedRoutine) {
      await vscode.window.showWarningMessage(
        "This L5X document does not contain any ladder routines yet.",
      );
      return;
    }
    await openLadderRoutine(this.context, document, selectedRoutine);
  }
}

export function setupLadderRoutineWebviewPanel(
  context: vscode.ExtensionContext,
  panel: vscode.WebviewPanel,
  document: PlcL5xDocument,
  selectedRoutine: RoutineNode,
  host: LadderRoutineWebviewHost = {},
): void {
  const title = ladderRoutineTitle(document, selectedRoutine);
  panel.title = title;
  configurePlcWebview(context, panel.webview);
  registerPlcDocumentWebviewPanel(panel, document, {
    view: "ladder",
    routineId: selectedRoutine.id,
  });
  const breakpointSubscription = vscode.debug.onDidChangeBreakpoints(() =>
    refreshPlcDocumentWebviews(document),
  );
  panel.onDidDispose(() => breakpointSubscription.dispose());
  panel.webview.onDidReceiveMessage(
    async (message: {
      type?: string;
      sourceUri?: string;
      line?: number;
      instructionId?: string;
      routineId?: string;
      rungId?: string;
      text?: string;
      updates?: Array<{ rungId?: string; text?: string }>;
      rungTexts?: string[];
      mnemonic?: string;
      operands?: string[];
    }) => {
      if (message.type === "ready") {
        const routine = currentRoutine(document, selectedRoutine);
        await publishVirtualLadderSources(document, routine);
        await postPlcDocument(panel.webview, document, {
          view: "ladder",
          routineId: selectedRoutine.id,
        });
      } else if (message.type === "toggleBreakpoint" && message.instructionId) {
        await toggleWebviewInstructionBreakpoint(message.instructionId);
        if (message.sourceUri) {
          await toggleSourceBreakpoint(vscode.Uri.parse(message.sourceUri), message.line ?? 0);
        }
        await postPlcDocument(panel.webview, document, {
          view: "ladder",
          routineId: selectedRoutine.id,
        });
      } else if (message.type === "openRung") {
        panel.reveal(vscode.ViewColumn.Active);
        await postPlcDocument(panel.webview, document, {
          view: "ladder",
          routineId: selectedRoutine.id,
        });
      } else if (message.type === "updateRung" && message.rungId && message.text !== undefined) {
        const routine = currentRoutine(document, selectedRoutine);
        const current = routine.rungs.find((rung) => rung.id === message.rungId);
        if (!current || current.text === message.text) return;
        const transaction = createRungTextTransaction(
          document.uri.toString(),
          routine.id,
          current.id,
          current.text,
          message.text,
        );
        document.apply(transaction);
        host.onDidEdit?.(transaction.label);
        await publishVirtualLadderSources(document, currentRoutine(document, routine));
        await postPlcDocument(panel.webview, document, {
          view: "ladder",
          routineId: selectedRoutine.id,
        });
      } else if (message.type === "updateRungs" && Array.isArray(message.updates)) {
        const routine = currentRoutine(document, selectedRoutine);
        const changes = message.updates
          .map((update) => {
            if (!update.rungId || update.text === undefined) return undefined;
            const current = routine.rungs.find((rung) => rung.id === update.rungId);
            if (!current || current.text === update.text) return undefined;
            return { rungId: current.id, before: current.text, after: update.text };
          })
          .filter((change) => change !== undefined);
        if (changes.length === 0) return;
        const transaction = createRungTextsTransaction(
          document.uri.toString(),
          routine.id,
          changes,
          "Move ladder instruction",
        );
        document.apply(transaction);
        host.onDidEdit?.(transaction.label);
        await publishVirtualLadderSources(document, currentRoutine(document, routine));
        await postPlcDocument(panel.webview, document, {
          view: "ladder",
          routineId: selectedRoutine.id,
        });
      } else if (message.type === "replaceRungs" && Array.isArray(message.rungTexts)) {
        const routine = currentRoutine(document, selectedRoutine);
        const before = routine.rungs.map((rung) => rung.text);
        if (sameRungTexts(before, message.rungTexts)) return;
        const transaction = createRoutineRungsTransaction(
          document.uri.toString(),
          routine.id,
          before,
          message.rungTexts,
        );
        document.apply(transaction);
        host.onDidEdit?.(transaction.label);
        await publishVirtualLadderSources(document, currentRoutine(document, routine));
        await postPlcDocument(panel.webview, document, {
          view: "ladder",
          routineId: selectedRoutine.id,
        });
      } else if (message.type === "undo") {
        if (!document.undo()) return;
        await publishVirtualLadderSources(document, currentRoutine(document, selectedRoutine));
        await refreshPlcDocumentWebviews(document);
      } else if (message.type === "redo") {
        if (!document.redo()) return;
        await publishVirtualLadderSources(document, currentRoutine(document, selectedRoutine));
        await refreshPlcDocumentWebviews(document);
      } else if (
        message.type === "goToInstructionTarget" &&
        message.mnemonic &&
        Array.isArray(message.operands)
      ) {
        await goToInstructionTarget(
          context,
          document,
          currentRoutine(document, selectedRoutine),
          message.mnemonic,
          message.operands,
        );
      }
    },
    undefined,
    [panel],
  );
  panel.webview.html = plcWebviewHtml(context, panel.webview, title, "ladder");
}

function currentRoutine(document: PlcL5xDocument, routine: RoutineNode): RoutineNode {
  return document.model.routines.byId[routine.id] ?? routine;
}

function sameRungTexts(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((text, index) => text === right[index]);
}

async function openLadderRoutine(
  context: vscode.ExtensionContext,
  document: PlcL5xDocument,
  routine: RoutineNode,
): Promise<void> {
  const ownerName = ladderRoutineOwnerName(document, routine);

  if (routine.type === "ST") {
    const uri = vscode.Uri.from({
      scheme: plcStructuredTextScheme,
      authority: "st",
      path: `/${encodeURIComponent(ownerName)}/${encodeURIComponent(routine.name)}.st`,
      query: `document=${encodeURIComponent(document.uri.toString())}&routine=${encodeURIComponent(routine.id)}`,
    });
    const textDocument = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(textDocument, { preview: true });
    return;
  }

  await publishVirtualLadderSources(document, routine);
  await vscode.commands.executeCommand(
    "vscode.openWith",
    createVirtualLadderRoutineSource(document, routine),
    ladderSourceEditorViewType,
    {
      viewColumn: vscode.ViewColumn.Active,
      preview: true,
    },
  );
}

async function goToInstructionTarget(
  context: vscode.ExtensionContext,
  document: PlcL5xDocument,
  selectedRoutine: RoutineNode,
  mnemonic: string,
  operands: string[],
): Promise<void> {
  const normalizedMnemonic = mnemonic.trim().toUpperCase();
  const targetName = operands[0]?.trim();

  if (normalizedMnemonic === "JSR" && targetName) {
    const routine = document.model.routines.all.find(
      (candidate) =>
        sameName(candidate.name, targetName) &&
        candidate.programName === selectedRoutine.programName &&
        candidate.aoiName === selectedRoutine.aoiName,
    );
    if (routine) {
      await openLadderRoutine(context, document, routine);
      return;
    }
    await vscode.window.showWarningMessage(`Routine '${targetName}' was not found.`);
    return;
  }

  const aoi = document.model.aois.all.find((candidate) => sameName(candidate.name, mnemonic));
  if (!aoi) return;

  const routine =
    (aoi.mainRoutineName
      ? aoi.routines.find((candidate) => sameName(candidate.name, aoi.mainRoutineName!))
      : undefined) ??
    aoi.routines.find((candidate) => candidate.type === "RLL") ??
    aoi.routines[0];
  if (!routine) {
    await vscode.window.showWarningMessage(`AOI '${aoi.name}' does not contain a routine.`);
    return;
  }
  await openLadderRoutine(context, document, routine);
}

function sameName(left: string | undefined, right: string | undefined): boolean {
  return left?.trim().toUpperCase() === right?.trim().toUpperCase();
}

export async function publishVirtualLadderSources(
  document: PlcL5xDocument,
  routine: RoutineNode,
): Promise<void> {
  for (const rung of routine.rungs) {
    const instructions = parseRungInstructions({
      routineId: routine.id,
      rungId: rung.id,
      rungNumber: rung.number,
      text: rung.text,
    });
    for (const [index, instruction] of instructions.entries()) {
      const uri = createVirtualLadderSource(document, routine, rung, instruction.id);
      await vscode.commands.executeCommand(
        "plc.virtualLadder.set",
        uri,
        [
          `// ${routine.name} rung ${rung.number} instruction ${index + 1}`,
          `${instruction.mnemonic}(${instruction.operands.join(", ")});`,
          `// runtimeInstructionId: ${instruction.id}`,
          `// l5x: ${document.uri.toString()}`,
        ].join("\n"),
      );
    }
  }
}

export function ladderRoutineTitle(document: PlcL5xDocument, routine: RoutineNode): string {
  return `${ladderRoutineOwnerName(document, routine)} / ${routine.name}`;
}

function ladderRoutineOwnerName(document: PlcL5xDocument, routine: RoutineNode): string {
  return routine.aoiName ?? routine.programName ?? document.model.controller.name;
}

async function toggleSourceBreakpoint(uri: vscode.Uri, line: number): Promise<void> {
  const existing = vscode.debug.breakpoints.find(
    (breakpoint): breakpoint is vscode.SourceBreakpoint =>
      breakpoint instanceof vscode.SourceBreakpoint &&
      breakpoint.location.uri.toString() === uri.toString(),
  );
  if (existing) {
    vscode.debug.removeBreakpoints([existing]);
    return;
  }
  vscode.debug.addBreakpoints([
    new vscode.SourceBreakpoint(new vscode.Location(uri, new vscode.Position(line, 0))),
  ]);
}
