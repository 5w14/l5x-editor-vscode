import * as vscode from "vscode";
import type { PlcDiagnosticLike } from "../documents/l5xSerializer";
import type { PlcL5xDocument } from "../documents/l5xCustomDocument";

export interface PlcDiagnosticCollections {
  l5x: vscode.DiagnosticCollection;
  runtimeCompile: vscode.DiagnosticCollection;
  ladder: vscode.DiagnosticCollection;
  rockwell: vscode.DiagnosticCollection;
  runtimeFaults: vscode.DiagnosticCollection;
}

export function createDiagnosticCollections(
  context: vscode.ExtensionContext,
): PlcDiagnosticCollections {
  const collections = {
    l5x: vscode.languages.createDiagnosticCollection("plc-l5x"),
    runtimeCompile: vscode.languages.createDiagnosticCollection("plc-runtime-compile"),
    ladder: vscode.languages.createDiagnosticCollection("plc-ladder"),
    rockwell: vscode.languages.createDiagnosticCollection("plc-rockwell"),
    runtimeFaults: vscode.languages.createDiagnosticCollection("plc-runtime-faults"),
  };
  context.subscriptions.push(
    collections.l5x,
    collections.runtimeCompile,
    collections.ladder,
    collections.rockwell,
    collections.runtimeFaults,
  );
  return collections;
}

export function updateL5xDiagnostics(
  collections: PlcDiagnosticCollections,
  document: PlcL5xDocument,
): void {
  collections.l5x.set(
    document.uri,
    document.diagnostics.map((diagnostic) => toVsCodeDiagnostic(diagnostic)),
  );
}

function toVsCodeDiagnostic(diagnostic: PlcDiagnosticLike): vscode.Diagnostic {
  const item = new vscode.Diagnostic(
    new vscode.Range(0, 0, 0, 1),
    diagnostic.message,
    diagnostic.severity === "error"
      ? vscode.DiagnosticSeverity.Error
      : diagnostic.severity === "warning"
        ? vscode.DiagnosticSeverity.Warning
        : vscode.DiagnosticSeverity.Information,
  );
  item.code = diagnostic.code;
  item.source = "plc-l5x";
  return item;
}
