import * as path from "node:path";
import * as vscode from "vscode";
import { reloadPlcWebviews } from "./editors/plcWebview";
import type { PlcOutputChannels } from "./logging";
import { log } from "./logging";

export function registerWebviewHotReload(
  context: vscode.ExtensionContext,
  channels: PlcOutputChannels,
): vscode.Disposable | undefined {
  if (context.extensionMode !== vscode.ExtensionMode.Development) return undefined;

  const webviewMediaDir = path.join(context.extensionPath, "media", "webviews");
  const watcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(webviewMediaDir, "**/*"),
  );
  let pending: NodeJS.Timeout | undefined;

  const scheduleReload = () => {
    if (pending) clearTimeout(pending);
    pending = setTimeout(() => {
      pending = undefined;
      log(channels.ide, "Reloading PLC webviews after webview bundle change.");
      void reloadPlcWebviews();
    }, 150);
  };

  watcher.onDidCreate(scheduleReload);
  watcher.onDidChange(scheduleReload);

  return {
    dispose: () => {
      if (pending) clearTimeout(pending);
      watcher.dispose();
    },
  };
}
