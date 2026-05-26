import * as vscode from "vscode";
import { parseVirtualLadderUri } from "../bridge/sourceMap";
import { PlcL5xDocument } from "../documents/l5xCustomDocument";
import type { L5xDocumentStore } from "../documents/l5xDocumentStore";
import {
  ladderRoutineTitle,
  publishVirtualLadderSources,
  setupLadderRoutineWebviewPanel,
} from "./ladderEditorProvider";
import { refreshPlcDocumentWebviews } from "./plcWebview";

class LadderSourceDocument implements vscode.CustomDocument {
  constructor(
    readonly uri: vscode.Uri,
    readonly l5xDocument: PlcL5xDocument,
    readonly routineId: string,
  ) {}

  dispose(): void {
    // The backing L5X document is owned by the shared document store.
  }
}

export class LadderSourceEditorProvider implements vscode.CustomEditorProvider<LadderSourceDocument> {
  static readonly viewType = "plc.ladderSource";

  private readonly _onDidChangeCustomDocument = new vscode.EventEmitter<
    vscode.CustomDocumentEditEvent<LadderSourceDocument>
  >();
  readonly onDidChangeCustomDocument = this._onDidChangeCustomDocument.event;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly store: L5xDocumentStore,
  ) {}

  async openCustomDocument(
    uri: vscode.Uri,
    _openContext: vscode.CustomDocumentOpenContext,
    token: vscode.CancellationToken,
  ): Promise<LadderSourceDocument> {
    const resolved = await this.resolveSource(uri, token);
    return new LadderSourceDocument(uri, resolved.document, resolved.routineId);
  }

  async resolveCustomEditor(
    document: LadderSourceDocument,
    webviewPanel: vscode.WebviewPanel,
    token: vscode.CancellationToken,
  ): Promise<void> {
    if (token.isCancellationRequested) return;
    const routine = document.l5xDocument.model.routines.byId[document.routineId];
    if (!routine) throw new Error("Unable to resolve PLC ladder routine.");

    webviewPanel.title = ladderRoutineTitle(document.l5xDocument, routine);
    setupLadderRoutineWebviewPanel(this.context, webviewPanel, document.l5xDocument, routine, {
      onDidEdit: (label) => this.fireEdit(document, label),
    });
  }

  async saveCustomDocument(
    document: LadderSourceDocument,
    cancellation: vscode.CancellationToken,
  ): Promise<void> {
    await document.l5xDocument.save(cancellation);
    this.store.markChanged(document.l5xDocument);
  }

  async saveCustomDocumentAs(
    document: LadderSourceDocument,
    destination: vscode.Uri,
    cancellation: vscode.CancellationToken,
  ): Promise<void> {
    await document.l5xDocument.saveAs(destination, cancellation);
    this.store.markChanged(document.l5xDocument);
  }

  async revertCustomDocument(
    document: LadderSourceDocument,
    cancellation: vscode.CancellationToken,
  ): Promise<void> {
    await document.l5xDocument.revert(cancellation);
    await this.refreshAfterHistoryChange(document);
  }

  backupCustomDocument(
    document: LadderSourceDocument,
    context: vscode.CustomDocumentBackupContext,
    cancellation: vscode.CancellationToken,
  ): Thenable<vscode.CustomDocumentBackup> {
    return document.l5xDocument.backup(context.destination, cancellation);
  }

  private async resolveSource(
    uri: vscode.Uri,
    token: vscode.CancellationToken,
  ): Promise<{ document: PlcL5xDocument; routineId: string }> {
    const parsed = parseVirtualLadderUri(uri);
    if (!parsed?.documentUri || !parsed.routineId) {
      throw new Error("Unable to resolve PLC ladder source.");
    }

    let document = this.store.get(parsed.documentUri);
    if (!document) {
      if (token.isCancellationRequested)
        throw new Error("Opening PLC ladder source was cancelled.");
      const bytes = await vscode.workspace.fs.readFile(parsed.documentUri);
      document = new PlcL5xDocument(parsed.documentUri, Buffer.from(bytes).toString("utf8"));
      this.store.set(document);
    }
    return { document, routineId: parsed.routineId };
  }

  private fireEdit(document: LadderSourceDocument, label: string): void {
    this._onDidChangeCustomDocument.fire({
      document,
      label,
      undo: async () => {
        if (!document.l5xDocument.undo()) return;
        await this.refreshAfterHistoryChange(document);
      },
      redo: async () => {
        if (!document.l5xDocument.redo()) return;
        await this.refreshAfterHistoryChange(document);
      },
    });
  }

  private async refreshAfterHistoryChange(document: LadderSourceDocument): Promise<void> {
    const routine = document.l5xDocument.model.routines.byId[document.routineId];
    if (routine) await publishVirtualLadderSources(document.l5xDocument, routine);
    this.store.markChanged(document.l5xDocument);
    await refreshPlcDocumentWebviews(document.l5xDocument);
  }
}
