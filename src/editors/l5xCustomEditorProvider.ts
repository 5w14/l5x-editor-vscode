import * as vscode from "vscode";
import { updateL5xDiagnostics, type PlcDiagnosticCollections } from "../bridge/diagnostics";
import { readBackupOrFile } from "../documents/l5xBackupStore";
import { PlcL5xDocument } from "../documents/l5xCustomDocument";
import { L5xDocumentStore } from "../documents/l5xDocumentStore";
import type { PlcOutputChannels } from "../logging";
import { log } from "../logging";
import { closeTabsForUri } from "../tabs";
import { postPlcDocument, refreshPlcDocumentWebviews } from "./plcWebview";

type WebviewMessage =
  | { type: "ready" }
  | { type: "openRoutine"; routineId: string }
  | { type: "openTags"; scope: "controller" | "program"; programName?: string };

export class L5xCustomEditorProvider implements vscode.CustomEditorProvider<PlcL5xDocument> {
  static readonly viewType = "plc.l5xEditor";

  private readonly _onDidChangeCustomDocument = new vscode.EventEmitter<
    vscode.CustomDocumentEditEvent<PlcL5xDocument>
  >();
  readonly onDidChangeCustomDocument = this._onDidChangeCustomDocument.event;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly store: L5xDocumentStore,
    private readonly diagnostics: PlcDiagnosticCollections,
    private readonly channels: PlcOutputChannels,
  ) {}

  async openCustomDocument(
    uri: vscode.Uri,
    openContext: vscode.CustomDocumentOpenContext,
    token: vscode.CancellationToken,
  ): Promise<PlcL5xDocument> {
    const text = await readBackupOrFile(uri, openContext.backupId, token);
    const document = new PlcL5xDocument(uri, text, openContext.backupId);
    this.store.set(document);
    const editSubscription = document.onDidApplyTransaction((transaction) => {
      this._onDidChangeCustomDocument.fire({
        document,
        label: transaction.label,
        undo: async () => {
          document.undo();
          this.store.markChanged(document);
          updateL5xDiagnostics(this.diagnostics, document);
          await refreshPlcDocumentWebviews(document);
        },
        redo: async () => {
          document.redo();
          this.store.markChanged(document);
          updateL5xDiagnostics(this.diagnostics, document);
          await refreshPlcDocumentWebviews(document);
        },
      });
      this.store.markChanged(document);
      updateL5xDiagnostics(this.diagnostics, document);
    });
    document.onDidDispose(() => editSubscription.dispose());
    updateL5xDiagnostics(this.diagnostics, document);
    log(this.channels.ide, `Opened L5X ${uri.fsPath}`);
    void vscode.commands.executeCommand("workbench.view.extension.plc");
    return document;
  }

  async resolveCustomEditor(
    document: PlcL5xDocument,
    webviewPanel: vscode.WebviewPanel,
    token: vscode.CancellationToken,
  ): Promise<void> {
    if (token.isCancellationRequested) return;
    await vscode.commands.executeCommand("workbench.view.extension.plc");
    webviewPanel.webview.html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <style>
    body {
      background: var(--vscode-editor-background);
      color: var(--vscode-editor-foreground);
      font-family: var(--vscode-font-family);
      display: flex;
      align-items: center;
      justify-content: center;
      height: 100vh;
      margin: 0;
      font-size: 13px;
    }
    .hint {
      opacity: 0.7;
      text-align: center;
    }
  </style>
</head>
<body>
  <div class="hint">Use the PLC Explorer sidebar to navigate and edit this L5X file.</div>
</body>
</html>`;
  }

  saveCustomDocument(
    document: PlcL5xDocument,
    cancellation: vscode.CancellationToken,
  ): Thenable<void> {
    return document.save(cancellation).then(() => {
      this.store.markChanged(document);
      updateL5xDiagnostics(this.diagnostics, document);
    });
  }

  saveCustomDocumentAs(
    document: PlcL5xDocument,
    destination: vscode.Uri,
    cancellation: vscode.CancellationToken,
  ): Thenable<void> {
    return document.saveAs(destination, cancellation).then(() => {
      this.store.markChanged(document);
      updateL5xDiagnostics(this.diagnostics, document);
    });
  }

  revertCustomDocument(
    document: PlcL5xDocument,
    cancellation: vscode.CancellationToken,
  ): Thenable<void> {
    return document.revert(cancellation).then(() => {
      this.store.markChanged(document);
      updateL5xDiagnostics(this.diagnostics, document);
    });
  }

  backupCustomDocument(
    document: PlcL5xDocument,
    context: vscode.CustomDocumentBackupContext,
    cancellation: vscode.CancellationToken,
  ): Thenable<vscode.CustomDocumentBackup> {
    return document.backup(context.destination, cancellation);
  }

  private async onMessage(
    document: PlcL5xDocument,
    webview: vscode.Webview,
    message: WebviewMessage,
  ): Promise<void> {
    switch (message.type) {
      case "openRoutine":
        await vscode.commands.executeCommand("plc.openLadderRoutine", {
          type: "routine",
          document,
          routine: document.model.routines.byId[message.routineId],
        });
        break;
      case "openTags":
        await vscode.commands.executeCommand("plc.openTagTable", {
          document,
          scope: message.scope,
          programName: message.programName,
        });
        break;
      case "ready":
        await postPlcDocument(webview, document, { view: "ladder" });
        break;
    }
  }
}
