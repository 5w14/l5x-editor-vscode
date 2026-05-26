import * as vscode from "vscode";
import type { LadderSemanticDiffResult } from "../diff/ladderSemanticDiff";

export class LadderDiffEditorProvider {
  async open(result: LadderSemanticDiffResult): Promise<void> {
    const uri = vscode.Uri.from({
      scheme: "plc-ladder",
      path: `/diff/${result.routineName}`,
      query: new URLSearchParams({ summary: JSON.stringify(result.summary) }).toString(),
    });
    const content = [
      `Diff: ${result.routineName}`,
      `Added: ${result.summary.added}`,
      `Removed: ${result.summary.removed}`,
      `Changed: ${result.summary.changed}`,
      `Moved: ${result.summary.moved}`,
    ].join("\n");
    await vscode.commands.executeCommand("plc.virtualLadder.set", uri, content);
    const textDocument = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(textDocument, { preview: false });
  }
}
