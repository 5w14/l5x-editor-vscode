import * as vscode from "vscode";

export interface RockwellArtifact {
  id: string;
  name: string;
  hash: string;
  uri?: vscode.Uri;
}

export async function openArtifact(artifact: RockwellArtifact): Promise<void> {
  if (!artifact.uri) {
    await vscode.window.showWarningMessage(`Artifact ${artifact.name} has no local L5X URI.`);
    return;
  }
  await vscode.commands.executeCommand("vscode.openWith", artifact.uri, "plc.l5xEditor");
}
