import * as vscode from "vscode";

export interface PlcOutputChannels {
  ide: vscode.OutputChannel;
  runtime: vscode.OutputChannel;
  rockwell: vscode.OutputChannel;
}

export function createOutputChannels(context: vscode.ExtensionContext): PlcOutputChannels {
  const channels = {
    ide: vscode.window.createOutputChannel("PLC IDE"),
    runtime: vscode.window.createOutputChannel("PLC Runtime"),
    rockwell: vscode.window.createOutputChannel("Rockwell Agent"),
  };
  context.subscriptions.push(channels.ide, channels.runtime, channels.rockwell);
  return channels;
}

export function log(channel: vscode.OutputChannel, message: string): void {
  channel.appendLine(`[${new Date().toISOString()}] ${message}`);
}
