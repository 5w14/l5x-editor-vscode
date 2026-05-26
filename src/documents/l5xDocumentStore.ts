import * as path from "node:path";
import * as vscode from "vscode";
import type { PlcOutputChannels } from "../logging";
import { log } from "../logging";
import { PlcL5xDocument } from "./l5xCustomDocument";

export class L5xDocumentStore implements vscode.Disposable {
  private readonly documents = new Map<string, PlcL5xDocument>();
  private readonly watchers = new Map<string, vscode.FileSystemWatcher>();
  private readonly _onDidChangeDocument = new vscode.EventEmitter<PlcL5xDocument | undefined>();
  readonly onDidChangeDocument = this._onDidChangeDocument.event;

  constructor(private readonly channels: PlcOutputChannels) {}

  all(): PlcL5xDocument[] {
    return [...this.documents.values()];
  }

  get(uri: vscode.Uri): PlcL5xDocument | undefined {
    return this.documents.get(uri.toString());
  }

  set(document: PlcL5xDocument): void {
    const key = document.uri.toString();
    this.documents.set(key, document);
    this.watch(document.uri);
    this._onDidChangeDocument.fire(document);
  }

  delete(uri: vscode.Uri): void {
    const key = uri.toString();
    this.documents.get(key)?.dispose();
    this.documents.delete(key);
    this.watchers.get(key)?.dispose();
    this.watchers.delete(key);
    this._onDidChangeDocument.fire(undefined);
  }

  markChanged(document: PlcL5xDocument): void {
    this._onDidChangeDocument.fire(document);
  }

  private watch(uri: vscode.Uri): void {
    const key = uri.toString();
    if (this.watchers.has(key) || uri.scheme !== "file") return;
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(path.dirname(uri.fsPath), path.basename(uri.fsPath)),
    );
    watcher.onDidChange(async (changed) => {
      if (changed.toString() !== key) return;
      const document = this.documents.get(key);
      if (!document || document.isDirty) return;
      const bytes = await vscode.workspace.fs.readFile(uri);
      document.markExternallyChanged(Buffer.from(bytes).toString("utf8"));
      log(this.channels.ide, `Reloaded externally changed L5X ${uri.fsPath}`);
      this._onDidChangeDocument.fire(document);
    });
    this.watchers.set(key, watcher);
  }

  dispose(): void {
    this._onDidChangeDocument.dispose();
    for (const watcher of this.watchers.values()) watcher.dispose();
    for (const document of this.documents.values()) document.dispose();
    this.watchers.clear();
    this.documents.clear();
  }
}
