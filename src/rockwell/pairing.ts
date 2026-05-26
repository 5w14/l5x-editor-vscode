import * as vscode from "vscode";

const tokenKey = "plc.rockwellAgent.token";

export async function storeRockwellToken(
  secrets: vscode.SecretStorage,
  token: string,
): Promise<void> {
  await secrets.store(tokenKey, token);
}

export async function getRockwellToken(secrets: vscode.SecretStorage): Promise<string | undefined> {
  return secrets.get(tokenKey);
}
