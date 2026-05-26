import * as path from "node:path";
import * as vscode from "vscode";
import { parseRungInstructions } from "../bridge/rungInstructions";
import { getPlcConfiguration } from "../configuration";
import type { PlcL5xDocument } from "../documents/l5xCustomDocument";
import { plcLadderScheme } from "../documents/virtualDocuments";
import { createVirtualLadderSource } from "../debug/virtualLadderSources";

export type PlcWebviewKind = "ladder" | "tags" | "aoi" | "detail";

export interface PlcWebviewOptions {
  view?: PlcWebviewKind;
  routineId?: string;
  programName?: string;
  aoiId?: string;
  detailKind?: "dataType" | "module";
  dataTypeName?: string;
  moduleId?: string;
}

const activePanels = new Set<vscode.WebviewPanel>();
const keyedPanels = new Map<string, vscode.WebviewPanel>();
let currentLadderInstructionId: string | undefined;
const webviewInstructionBreakpoints = new Map<string, boolean>();
const webviewInstructionBreakpointsChanged = new vscode.EventEmitter<void>();
export const onDidChangeWebviewInstructionBreakpoints = webviewInstructionBreakpointsChanged.event;
const documentPanels = new Map<
  vscode.WebviewPanel,
  {
    document: PlcL5xDocument;
    options: PlcWebviewOptions;
  }
>();

export function registerPlcWebviewPanel(panel: vscode.WebviewPanel): vscode.Disposable {
  activePanels.add(panel);
  const disposable = panel.onDidDispose(() => {
    activePanels.delete(panel);
    documentPanels.delete(panel);
  });
  return {
    dispose: () => {
      activePanels.delete(panel);
      documentPanels.delete(panel);
      disposable.dispose();
    },
  };
}

export function registerPlcDocumentWebviewPanel(
  panel: vscode.WebviewPanel,
  document: PlcL5xDocument,
  options: PlcWebviewOptions = {},
): void {
  documentPanels.set(panel, { document, options });
  panel.onDidDispose(() => documentPanels.delete(panel));
}

export async function refreshPlcDocumentWebviews(document?: PlcL5xDocument): Promise<void> {
  await Promise.all(
    [...documentPanels.entries()]
      .filter(([, registration]) => !document || registration.document === document)
      .map(([panel, registration]) =>
        postPlcDocument(panel.webview, registration.document, registration.options),
      ),
  );
}

export function getOrCreatePlcWebviewPanel(options: {
  key: string;
  viewType: string;
  title: string;
  column?: vscode.ViewColumn;
}): { panel: vscode.WebviewPanel; created: boolean } {
  const existing = keyedPanels.get(options.key);
  if (existing) {
    existing.reveal(options.column ?? vscode.ViewColumn.Active);
    return { panel: existing, created: false };
  }

  const panel = vscode.window.createWebviewPanel(
    options.viewType,
    options.title,
    options.column ?? vscode.ViewColumn.Active,
    { retainContextWhenHidden: true },
  );
  keyedPanels.set(options.key, panel);
  registerPlcWebviewPanel(panel);
  panel.onDidDispose(() => keyedPanels.delete(options.key));
  return { panel, created: true };
}

export async function reloadPlcWebviews(): Promise<void> {
  await Promise.all(
    [...activePanels].map((panel) => panel.webview.postMessage({ type: "reload" })),
  );
}

export async function setCurrentLadderInstruction(
  instructionId: string | undefined,
): Promise<void> {
  if (currentLadderInstructionId === instructionId) return;
  currentLadderInstructionId = instructionId;
  await refreshPlcDocumentWebviews();
}

export async function toggleWebviewInstructionBreakpoint(instructionId: string): Promise<void> {
  const enabled = !(webviewInstructionBreakpoints.get(instructionId) ?? false);
  if (enabled) webviewInstructionBreakpoints.set(instructionId, true);
  else webviewInstructionBreakpoints.delete(instructionId);
  webviewInstructionBreakpointsChanged.fire();
  await refreshPlcDocumentWebviews();
}

export function webviewInstructionBreakpointIds(): string[] {
  return [...webviewInstructionBreakpoints.entries()]
    .filter(([, enabled]) => enabled)
    .map(([instructionId]) => instructionId);
}

export function clearWebviewInstructionBreakpoints(instructionIds: string[]): boolean {
  let changed = false;
  for (const instructionId of instructionIds) {
    changed = webviewInstructionBreakpoints.delete(instructionId) || changed;
  }
  if (changed) {
    webviewInstructionBreakpointsChanged.fire();
    void refreshPlcDocumentWebviews();
  }
  return changed;
}

export function configurePlcWebview(
  context: vscode.ExtensionContext,
  webview: vscode.Webview,
): void {
  webview.options = {
    enableScripts: true,
    localResourceRoots: [vscode.Uri.file(path.join(context.extensionPath, "media", "webviews"))],
  };
}

export async function postPlcDocument(
  webview: vscode.Webview,
  document: PlcL5xDocument,
  options: PlcWebviewOptions = {},
): Promise<void> {
  await webview.postMessage({
    type: "document",
    document: {
      uri: document.uri.toString(),
      controller: document.model.controller,
      programs: document.model.programs,
      tags: document.model.tags,
      dataTypes: document.model.dataTypes.all,
      aois: document.model.aois.all,
      diagnostics: document.diagnostics,
      theme: getPlcConfiguration(),
      view: options.view ?? "ladder",
      routineId: options.routineId,
      programName: options.programName,
      aoiId: options.aoiId,
      detailKind: options.detailKind,
      dataTypeName: options.dataTypeName,
      moduleId: options.moduleId,
      modules: document.model.modules,
      ladderDebug: buildLadderDebugMetadata(document),
    },
  });
}

export interface LadderDebugMetadata {
  breakpoints: Record<string, boolean>;
  currentInstructionId?: string;
  instructions: Record<
    string,
    Array<{
      id: string;
      mnemonic: string;
      operands: string[];
      path: string;
      sourceUri: string;
      line: number;
      start: number;
      end: number;
    }>
  >;
}

export function buildLadderDebugMetadata(document: PlcL5xDocument): LadderDebugMetadata {
  const breakpoints = new Set(
    vscode.debug.breakpoints
      .filter(
        (breakpoint): breakpoint is vscode.SourceBreakpoint =>
          breakpoint instanceof vscode.SourceBreakpoint &&
          breakpoint.enabled &&
          breakpoint.location.uri.scheme === plcLadderScheme,
      )
      .map((breakpoint) => breakpoint.location.uri.toString()),
  );
  const instructions: LadderDebugMetadata["instructions"] = {};
  for (const routine of document.model.routines.all) {
    for (const rung of routine.rungs) {
      const parsed = parseRungInstructions({
        routineId: routine.id,
        rungId: rung.id,
        rungNumber: rung.number,
        text: rung.text,
      });
      instructions[rung.id] = parsed.map((instruction, index) => {
        const uri = createVirtualLadderSource(document, routine, rung, instruction.id);
        return {
          id: instruction.id,
          mnemonic: instruction.mnemonic,
          operands: instruction.operands,
          path: instruction.path,
          sourceUri: uri.toString(),
          line: 1,
          start: instruction.start,
          end: instruction.end,
        };
      });
    }
  }
  return {
    breakpoints: Object.fromEntries(
      Object.values(instructions)
        .flat()
        .map((instruction) => [
          instruction.id,
          webviewInstructionBreakpoints.get(instruction.id) ??
            breakpoints.has(instruction.sourceUri),
        ]),
    ),
    currentInstructionId: currentLadderInstructionId,
    instructions,
  };
}

export function plcWebviewHtml(
  context: vscode.ExtensionContext,
  webview: vscode.Webview,
  title: string,
  entry: PlcWebviewKind,
): string {
  const scriptUri = webview.asWebviewUri(
    vscode.Uri.file(path.join(context.extensionPath, "media", "webviews", `${entry}.js`)),
  );
  const styleUri = webview.asWebviewUri(
    vscode.Uri.file(path.join(context.extensionPath, "media", "webviews", "styles.css")),
  );
  const nonce = createNonce();
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data:; style-src ${webview.cspSource} 'unsafe-inline'; script-src ${webview.cspSource} 'nonce-${nonce}';">
  <link rel="stylesheet" href="${styleUri}">
  <title>${escapeHtml(title)}</title>
</head>
<body>
  <div id="root"></div>
  <noscript>${escapeHtml(title)} requires scripts to render.</noscript>
  <script nonce="${nonce}" type="module" src="${scriptUri}"></script>
</body>
</html>`;
}

function createNonce(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let value = "";
  for (let i = 0; i < 32; i++) value += chars.charAt(Math.floor(Math.random() * chars.length));
  return value;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}
