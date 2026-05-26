import * as vscode from "vscode";
import { LadderDiffEditorProvider } from "../editors/ladderDiffEditorProvider";
import { diffRoutines } from "./ladderSemanticDiff";
import { LadderVersionStore } from "./ladderVersionStore";

export class CompareCommands {
  private readonly diffEditor = new LadderDiffEditorProvider();

  constructor(private readonly versions: LadderVersionStore) {}

  async compareWithSaved(
    routineId: string,
    current: Parameters<typeof diffRoutines>[1],
  ): Promise<void> {
    const baseline = this.versions.getBaseline(routineId);
    if (!baseline) {
      await vscode.window.showInformationMessage("No saved ladder baseline is available yet.");
      return;
    }
    await this.diffEditor.open(diffRoutines(baseline, current));
  }
}
