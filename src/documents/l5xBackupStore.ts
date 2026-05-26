import * as vscode from "vscode";

export async function readBackupOrFile(
  uri: vscode.Uri,
  backupId: string | undefined,
  cancellation: vscode.CancellationToken,
): Promise<string> {
  if (cancellation.isCancellationRequested) return "";
  const source = backupId ? vscode.Uri.parse(backupId) : uri;
  const bytes = await vscode.workspace.fs.readFile(source);
  return Buffer.from(bytes).toString("utf8");
}
