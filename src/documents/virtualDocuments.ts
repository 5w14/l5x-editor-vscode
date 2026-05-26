import * as vscode from "vscode";
import { updateL5xDiagnostics, type PlcDiagnosticCollections } from "../bridge/diagnostics";
import { createStructuredTextTransaction } from "./editTransactions";
import type { L5xDocumentStore } from "./l5xDocumentStore";

export const plcLadderScheme = "plc-ladder";
export const plcStructuredTextScheme = "plc-st";

export class VirtualLadderDocumentProvider implements vscode.TextDocumentContentProvider {
  private readonly _onDidChange = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this._onDidChange.event;
  private readonly contents = new Map<string, string>();

  set(uri: vscode.Uri, content: string): void {
    this.contents.set(uri.toString(), content);
    this._onDidChange.fire(uri);
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.contents.get(uri.toString()) ?? `// Virtual ladder source\n// ${uri.toString()}\n`;
  }
}

export class StructuredTextFileSystemProvider implements vscode.FileSystemProvider {
  private readonly _onDidChangeFile = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
  readonly onDidChangeFile = this._onDidChangeFile.event;

  constructor(
    private readonly documents: L5xDocumentStore,
    private readonly diagnostics: PlcDiagnosticCollections,
  ) {}

  watch(): vscode.Disposable {
    return new vscode.Disposable(() => undefined);
  }

  stat(uri: vscode.Uri): vscode.FileStat {
    const content = this.readRoutineText(uri);
    return {
      type: vscode.FileType.File,
      ctime: 0,
      mtime: Date.now(),
      size: Buffer.byteLength(content, "utf8"),
    };
  }

  readDirectory(): [string, vscode.FileType][] {
    return [];
  }

  createDirectory(): void {
    throw vscode.FileSystemError.NoPermissions("Structured Text folders are virtual.");
  }

  readFile(uri: vscode.Uri): Uint8Array {
    return Buffer.from(this.readRoutineText(uri), "utf8");
  }

  async writeFile(uri: vscode.Uri, content: Uint8Array): Promise<void> {
    const resolved = this.resolve(uri);
    const document = this.documents.get(resolved.documentUri);
    const routine = document?.model.routines.byId[resolved.routineId];
    if (!document || !routine) throw vscode.FileSystemError.FileNotFound(uri);

    const before = routine.stLines.map((line) => line.text).join("\n");
    const after = Buffer.from(content).toString("utf8");
    if (before !== after) {
      document.apply(createStructuredTextTransaction(document.uri.toString(), routine.id, before, after));
      updateL5xDiagnostics(this.diagnostics, document);
    }
    const cancellation = new vscode.CancellationTokenSource();
    try {
      await document.save(cancellation.token);
    } finally {
      cancellation.dispose();
    }
    this.documents.markChanged(document);
    this._onDidChangeFile.fire([{ type: vscode.FileChangeType.Changed, uri }]);
  }

  delete(): void {
    throw vscode.FileSystemError.NoPermissions("Structured Text routines cannot be deleted here.");
  }

  rename(): void {
    throw vscode.FileSystemError.NoPermissions("Structured Text routines cannot be renamed here.");
  }

  private readRoutineText(uri: vscode.Uri): string {
    const resolved = this.resolve(uri);
    const document = this.documents.get(resolved.documentUri);
    const routine = document?.model.routines.byId[resolved.routineId];
    if (!routine) throw vscode.FileSystemError.FileNotFound(uri);
    return routine.stLines.map((line) => line.text).join("\n");
  }

  private resolve(uri: vscode.Uri): { documentUri: vscode.Uri; routineId: string } {
    const params = new URLSearchParams(uri.query);
    const document = params.get("document");
    const routineId = params.get("routine");
    if (!document || !routineId) throw vscode.FileSystemError.FileNotFound(uri);
    return {
      documentUri: vscode.Uri.parse(document),
      routineId,
    };
  }
}
