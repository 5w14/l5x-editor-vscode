import * as vscode from "vscode";
import { createDiagnosticCollections } from "./bridge/diagnostics";
import { registerCommands } from "./commands";
import { L5xDocumentStore } from "./documents/l5xDocumentStore";
import {
  StructuredTextFileSystemProvider,
  VirtualLadderDocumentProvider,
  plcLadderScheme,
  plcStructuredTextScheme,
} from "./documents/virtualDocuments";
import { L5xCustomEditorProvider } from "./editors/l5xCustomEditorProvider";
import { LadderSourceEditorProvider } from "./editors/ladderSourceEditorProvider";
import {
  PlcDebugAdapterDescriptorFactory,
  PlcDebugConfigurationProvider,
} from "./debug/plcDebugAdapter";
import { createOutputChannels } from "./logging";
import { RuntimeManager } from "./runtime/runtimeManager";
import { RockwellAgentClient } from "./rockwell/agentClient";
import { PlcExplorerProvider } from "./trees/plcExplorerProvider";
import { PlcTreeDragAndDropController } from "./trees/plcTreeDragDrop";
import type { PlcTreeItem } from "./trees/plcTreeItems";
import { registerWebviewHotReload } from "./webviewHotReload";

export function activate(context: vscode.ExtensionContext): void {
  const channels = createOutputChannels(context);
  const diagnostics = createDiagnosticCollections(context);
  const documents = new L5xDocumentStore(channels);
  const runtime = new RuntimeManager(context, channels);
  const rockwell = new RockwellAgentClient(context, channels);
  const virtualLadder = new VirtualLadderDocumentProvider();
  const explorer = new PlcExplorerProvider(documents);
  const webviewHotReload = registerWebviewHotReload(context, channels);
  const plcExplorerTree = vscode.window.createTreeView("plcExplorer", {
    treeDataProvider: explorer,
    dragAndDropController: new PlcTreeDragAndDropController(),
    showCollapseAll: true,
  });

  plcExplorerTree.onDidChangeSelection((event) => {
    const item = event.selection[0] as PlcTreeItem | undefined;
    if (!item) return;
    if (item.payload.type === "routine") {
      void vscode.commands.executeCommand("plc.openLadderRoutine", item.payload);
    } else if (item.payload.type === "aoi") {
      void vscode.commands.executeCommand("plc.openAoi", item.payload);
    } else if (item.payload.type === "programTags" || item.payload.type === "controllerTags") {
      void vscode.commands.executeCommand("plc.openTagTable", item.payload);
    } else if (item.payload.type === "dataType") {
      void vscode.commands.executeCommand("plc.openDataType", item.payload);
    } else if (item.payload.type === "module") {
      void vscode.commands.executeCommand("plc.openModule", item.payload);
    }
  });

  context.subscriptions.push(
    documents,
    runtime,
    vscode.workspace.registerTextDocumentContentProvider(plcLadderScheme, virtualLadder),
    vscode.workspace.registerFileSystemProvider(
      plcStructuredTextScheme,
      new StructuredTextFileSystemProvider(documents, diagnostics),
      { isCaseSensitive: true },
    ),
    plcExplorerTree,
    vscode.window.registerCustomEditorProvider(
      L5xCustomEditorProvider.viewType,
      new L5xCustomEditorProvider(context, documents, diagnostics, channels),
      {
        webviewOptions: { retainContextWhenHidden: true },
        supportsMultipleEditorsPerDocument: true,
      },
    ),
    vscode.window.registerCustomEditorProvider(
      LadderSourceEditorProvider.viewType,
      new LadderSourceEditorProvider(context, documents),
      {
        webviewOptions: { retainContextWhenHidden: true },
      },
    ),
    vscode.debug.registerDebugConfigurationProvider(
      "plc-runtime",
      new PlcDebugConfigurationProvider(),
    ),
    vscode.debug.registerDebugAdapterDescriptorFactory(
      "plc-runtime",
      new PlcDebugAdapterDescriptorFactory(runtime, documents, virtualLadder),
    ),
    ...registerCommands({
      context,
      documents,
      diagnostics,
      runtime,
      rockwell,
      virtualLadder,
      explorer,
      explorerTree: plcExplorerTree,
    }),
  );
  if (webviewHotReload) context.subscriptions.push(webviewHotReload);

  channels.ide.appendLine("PLC IDE extension activated.");
}

export function deactivate(): void {
  // VS Code disposes registered subscriptions.
}
