import * as vscode from "vscode";

export type RuntimeMode = "embeddedWorker" | "externalJsonRpc";

export interface PlcConfiguration {
  runtimeDefaultMode: RuntimeMode;
  runtimeExternalUrl: string;
  runtimeWorkerScanIntervalMs: number;
  runtimeRestoreTagValues: boolean;
  preserveUnknownXml: boolean;
  ladderDiffMode: "semantic" | "xml";
  rockwellAgentEndpoint: string;
  runtimeEipPort: number | undefined;
  runtimeEipDebug: boolean;
  themeBrand: string;
  themeBackground: string;
  themeText: string;
}

export function getPlcConfiguration(): PlcConfiguration {
  const config = vscode.workspace.getConfiguration("plc");
  return {
    runtimeDefaultMode: config.get<RuntimeMode>("runtime.defaultMode", "embeddedWorker"),
    runtimeExternalUrl: config.get("runtime.externalUrl", "ws://127.0.0.1:7346/rpc"),
    runtimeWorkerScanIntervalMs: config.get("runtime.workerScanIntervalMs", 50),
    runtimeRestoreTagValues: config.get("runtime.restoreTagValues", true),
    preserveUnknownXml: config.get("l5x.preserveUnknownXml", true),
    ladderDiffMode: config.get<"semantic" | "xml">("ladder.diffMode", "semantic"),
    rockwellAgentEndpoint: config.get("rockwellAgent.endpoint", "https://localhost:7345"),
    runtimeEipPort: config.get<number | undefined>("runtime.eipPort", 44818),
    runtimeEipDebug: config.get("runtime.eipDebug", false),
    themeBrand: config.get("theme.brand", ""),
    themeBackground: config.get("theme.background", ""),
    themeText: config.get("theme.text", ""),
  };
}
