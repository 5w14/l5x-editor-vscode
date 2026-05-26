import * as path from "node:path";
import * as vscode from "vscode";
import type { L5xRuntimeCompileResult } from "../bridge/l5xToProgramSource";
import type { PlcSourceMap } from "../bridge/sourceMap";
import { EditTransactionHistory, type L5xEditTransaction } from "./editTransactions";
import { exportL5x, parseL5x, type ParsedL5xDocument } from "./l5xSerializer";

export class PlcL5xDocument implements vscode.CustomDocument {
  readonly history = new EditTransactionHistory();
  sourceMap: PlcSourceMap | undefined;
  runtimeCompileResult: L5xRuntimeCompileResult | undefined;

  private readonly _onDidDispose = new vscode.EventEmitter<void>();
  readonly onDidDispose = this._onDidDispose.event;
  private readonly _onDidApplyTransaction = new vscode.EventEmitter<L5xEditTransaction>();
  readonly onDidApplyTransaction = this._onDidApplyTransaction.event;

  private _model: ParsedL5xDocument;
  private _text: string;
  private _dirty = false;

  constructor(
    readonly uri: vscode.Uri,
    text: string,
    readonly backupId?: string,
  ) {
    this._text = text;
    this._model = parseL5x(text, path.basename(uri.fsPath));
  }

  get model(): ParsedL5xDocument {
    return this._model;
  }

  get text(): string {
    return this._text;
  }

  get isDirty(): boolean {
    return this._dirty;
  }

  get diagnostics() {
    return this._model.diagnostics;
  }

  apply(transaction: L5xEditTransaction): void {
    this._model = transaction.apply(this._model);
    this._text = exportL5x(this._model);
    this._dirty = true;
    this.history.push(transaction);
    this._onDidApplyTransaction.fire(transaction);
  }

  undo(): boolean {
    const next = this.history.undo(this._model);
    if (!next) return false;
    this._model = next;
    this._text = exportL5x(this._model);
    this._dirty = true;
    return true;
  }

  redo(): boolean {
    const next = this.history.redo(this._model);
    if (!next) return false;
    this._model = next;
    this._text = exportL5x(this._model);
    this._dirty = true;
    return true;
  }

  async save(cancellation: vscode.CancellationToken): Promise<void> {
    if (cancellation.isCancellationRequested) return;
    await vscode.workspace.fs.writeFile(this.uri, Buffer.from(this._text, "utf8"));
    this.markSaved();
  }

  async saveAs(targetResource: vscode.Uri, cancellation: vscode.CancellationToken): Promise<void> {
    if (cancellation.isCancellationRequested) return;
    await vscode.workspace.fs.writeFile(targetResource, Buffer.from(this._text, "utf8"));
    this.markSaved();
  }

  async revert(cancellation: vscode.CancellationToken): Promise<void> {
    if (cancellation.isCancellationRequested) return;
    const bytes = await vscode.workspace.fs.readFile(this.uri);
    this.replaceText(Buffer.from(bytes).toString("utf8"));
    this.markSaved();
  }

  async backup(
    destination: vscode.Uri,
    cancellation: vscode.CancellationToken,
  ): Promise<vscode.CustomDocumentBackup> {
    if (!cancellation.isCancellationRequested) {
      await vscode.workspace.fs.writeFile(destination, Buffer.from(this._text, "utf8"));
    }
    return {
      id: destination.toString(),
      delete: async () => {
        try {
          await vscode.workspace.fs.delete(destination);
        } catch {
          // VS Code may delete hot-exit backups before this callback runs.
        }
      },
    };
  }

  replaceText(text: string): void {
    this._text = text;
    this._model = parseL5x(text, path.basename(this.uri.fsPath));
  }

  markExternallyChanged(text: string): void {
    this.replaceText(text);
    this._dirty = false;
    this.history.clear();
  }

  markSaved(): void {
    this._dirty = false;
    this.history.clear();
  }

  dispose(): void {
    this._onDidDispose.fire();
    this._onDidDispose.dispose();
    this._onDidApplyTransaction.dispose();
  }
}
