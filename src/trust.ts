import * as vscode from "vscode";

const trustedExternalRuntimeUrlsKey = "plc.trustedExternalRuntimeUrls";
const trustedRockwellEndpointsKey = "plc.trustedRockwellEndpoints";

export function requireWorkspaceTrust(operation: string): boolean {
  if (vscode.workspace.isTrusted) return true;
  void vscode.window.showWarningMessage(
    `${operation} is disabled until this workspace is trusted.`,
  );
  return false;
}

export async function requireTrustedEndpoint(
  context: vscode.ExtensionContext,
  kind: "runtime" | "rockwell",
  endpoint: string,
): Promise<boolean> {
  const key = kind === "runtime" ? trustedExternalRuntimeUrlsKey : trustedRockwellEndpointsKey;
  const trusted = context.globalState.get<string[]>(key, []);
  if (trusted.includes(endpoint)) return true;

  const choice = await vscode.window.showWarningMessage(
    `Trust ${kind === "runtime" ? "external runtime URL" : "Rockwell Agent endpoint"} ${endpoint}?`,
    { modal: true },
    "Trust",
  );
  if (choice !== "Trust") return false;
  await context.globalState.update(key, [...trusted, endpoint]);
  return true;
}
