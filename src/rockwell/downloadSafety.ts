import * as vscode from "vscode";
import type { RockwellArtifact } from "./artifacts";

export async function confirmGuardedDownload(
  endpoint: string,
  controllerPath: string,
  artifact: RockwellArtifact,
): Promise<boolean> {
  const choice = await vscode.window.showWarningMessage(
    `Prepare download to ${controllerPath} through ${endpoint}. Artifact ${artifact.name} hash ${artifact.hash}. Post-download mode: Program.`,
    { modal: true },
    "Confirm Download",
  );
  return choice === "Confirm Download";
}
