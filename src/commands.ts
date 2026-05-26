import * as vscode from "vscode";
import { updateL5xDiagnostics, type PlcDiagnosticCollections } from "./bridge/diagnostics";
import { getPlcConfiguration } from "./configuration";
import {
  createAoiCreateTransaction,
  createDataTypeCreateTransaction,
  createModuleCreateTransaction,
  createProgramCreateTransaction,
  createRoutineCreateTransaction,
  createRoutineDeleteTransaction,
  createTaskCreateTransaction,
  createTagCreateTransaction,
  createTagDeleteTransaction,
} from "./documents/editTransactions";
import { PlcL5xDocument } from "./documents/l5xCustomDocument";
import type { L5xDocumentStore } from "./documents/l5xDocumentStore";
import { parseL5x } from "./documents/l5xSerializer";
import { diffRoutines } from "./diff/ladderSemanticDiff";
import { LadderDiffEditorProvider } from "./editors/ladderDiffEditorProvider";
import type { VirtualLadderDocumentProvider } from "./documents/virtualDocuments";
import { AoiEditorProvider } from "./editors/aoiEditorProvider";
import { DetailEditorProvider } from "./editors/detailEditorProvider";
import { LadderEditorProvider } from "./editors/ladderEditorProvider";
import { refreshPlcDocumentWebviews } from "./editors/plcWebview";
import { TagEditorProvider } from "./editors/tagEditorProvider";
import type { RuntimeManager } from "./runtime/runtimeManager";
import type { RockwellAgentClient } from "./rockwell/agentClient";
import { closeTabsForUri } from "./tabs";
import type { PlcExplorerProvider } from "./trees/plcExplorerProvider";
import type { PlcTreePayload } from "./trees/plcTreeItems";

export interface CommandDependencies {
  context: vscode.ExtensionContext;
  documents: L5xDocumentStore;
  diagnostics: PlcDiagnosticCollections;
  runtime: RuntimeManager;
  rockwell: RockwellAgentClient;
  virtualLadder: VirtualLadderDocumentProvider;
  explorer: PlcExplorerProvider;
  explorerTree: vscode.TreeView<any>;
}

export function registerCommands(deps: CommandDependencies): vscode.Disposable[] {
  const ladderEditor = new LadderEditorProvider(deps.context);
  const ladderDiffEditor = new LadderDiffEditorProvider();
  const tagEditor = new TagEditorProvider(deps.context, deps.runtime);
  const aoiEditor = new AoiEditorProvider(deps.context);
  const detailEditor = new DetailEditorProvider(deps.context);

  const register = (command: string, callback: (...args: any[]) => unknown) =>
    vscode.commands.registerCommand(command, callback);

  return [
    register("plc.openL5x", async (uri?: vscode.Uri) => {
      const target = uri ?? (await pickL5xFile());
      if (!target) return;
      const existing = deps.documents.get(target);
      if (existing) {
        deps.documents.markChanged(existing);
      } else {
        const bytes = await vscode.workspace.fs.readFile(target);
        const document = new PlcL5xDocument(target, Buffer.from(bytes).toString("utf8"));
        deps.documents.set(document);
        updateL5xDiagnostics(deps.diagnostics, document);
      }
      await closeTabsForUri(target);
      await vscode.commands.executeCommand("workbench.view.extension.plc");
      const treeItem = deps.explorer.getDocumentTreeItem(target);
      if (treeItem) {
        await deps.explorerTree.reveal(treeItem, { focus: true, select: true, expand: 1 });
      }
    }),
    register("plc.exportL5x", async () => {
      const document = activeDocument(deps.documents);
      if (!document) return;
      const target = await vscode.window.showSaveDialog({
        defaultUri: document.uri.with({
          path: document.uri.path.replace(/\.l5x$/i, ".exported.l5x"),
        }),
        filters: { "L5X files": ["l5x"] },
      });
      if (!target) return;
      await document.saveAs(target, new vscode.CancellationTokenSource().token);
    }),
    register("plc.revealInPlcExplorer", () => vscode.commands.executeCommand("plcExplorer.focus")),
    register("plc.closeProject", async (payload?: PlcTreePayload | { document?: unknown }) => {
      const document =
        "document" in (payload ?? {})
          ? (payload as { document?: unknown }).document
          : activeDocument(deps.documents);
      if (!document) return;
      deps.documents.delete((document as { uri: vscode.Uri }).uri);
    }),
    register(
      "plc.openLadderRoutine",
      async (payload?: PlcTreePayload | { document?: unknown; routine?: unknown }) => {
        const document =
          "document" in (payload ?? {})
            ? (payload as { document?: unknown }).document
            : activeDocument(deps.documents);
        const routine =
          "routine" in (payload ?? {}) ? (payload as { routine?: unknown }).routine : undefined;
        if (!document) {
          await vscode.window.showWarningMessage(
            "Open an L5X document before opening ladder logic.",
          );
          return;
        }
        await ladderEditor.open(document as never, routine as never);
      },
    ),
    register(
      "plc.openTagTable",
      async (payload?: PlcTreePayload | { document?: unknown; programName?: string }) => {
        const document =
          "document" in (payload ?? {})
            ? (payload as { document?: unknown }).document
            : activeDocument(deps.documents);
        const programName =
          "program" in (payload ?? {}) &&
          typeof (payload as { program?: { name?: string } }).program?.name === "string"
            ? (payload as { program: { name: string } }).program.name
            : (payload as { programName?: string } | undefined)?.programName;
        if (!document) {
          await vscode.window.showWarningMessage("Open an L5X document before opening tags.");
          return;
        }
        await tagEditor.open(document as never, programName);
      },
    ),
    register(
      "plc.openAoi",
      async (payload?: PlcTreePayload | { document?: unknown; aoi?: unknown }) => {
        const document =
          "document" in (payload ?? {})
            ? (payload as { document?: unknown }).document
            : activeDocument(deps.documents);
        const aoi = "aoi" in (payload ?? {}) ? (payload as { aoi?: unknown }).aoi : undefined;
        if (!document) {
          await vscode.window.showWarningMessage("Open an L5X document before opening an AOI.");
          return;
        }
        await aoiEditor.open(document as never, aoi as never);
      },
    ),
    register(
      "plc.openDataType",
      async (payload?: PlcTreePayload | { document?: unknown; dataType?: unknown }) => {
        const document =
          "document" in (payload ?? {})
            ? (payload as { document?: unknown }).document
            : activeDocument(deps.documents);
        const dataType =
          "dataType" in (payload ?? {}) ? (payload as { dataType?: unknown }).dataType : undefined;
        if (!document) return;
        await detailEditor.openDataType(document as never, dataType as never);
      },
    ),
    register(
      "plc.openModule",
      async (payload?: PlcTreePayload | { document?: unknown; module?: unknown }) => {
        const document =
          "document" in (payload ?? {})
            ? (payload as { document?: unknown }).document
            : activeDocument(deps.documents);
        const module =
          "module" in (payload ?? {}) ? (payload as { module?: unknown }).module : undefined;
        if (!document) return;
        await detailEditor.openModule(document as never, module as never);
      },
    ),
    register("plc.compareLadderWithSaved", async (payload?: PlcTreePayload) => {
      const document = payload && "document" in payload ? payload.document : activeDocument(deps.documents);
      const routine = payload?.type === "routine" ? payload.routine : document?.model.routines.all[0];
      if (!document || !routine) return;
      const bytes = await vscode.workspace.fs.readFile(document.uri);
      const saved = parseL5x(Buffer.from(bytes).toString("utf8"), document.model.sourceName);
      const savedRoutine = saved.routines.byId[routine.id];
      if (!savedRoutine) {
        await vscode.window.showWarningMessage(`Saved file does not contain routine '${routine.name}'.`);
        return;
      }
      await ladderDiffEditor.open(diffRoutines(savedRoutine, routine));
    }),
    register("plc.compareLadderWithFile", async (payload?: PlcTreePayload) => {
      const document = payload && "document" in payload ? payload.document : activeDocument(deps.documents);
      const routine = payload?.type === "routine" ? payload.routine : document?.model.routines.all[0];
      if (!document || !routine) return;
      const [picked] = (await vscode.window.showOpenDialog({
        canSelectMany: false,
        filters: { "L5X files": ["l5x"] },
      })) ?? [];
      if (!picked) return;
      const bytes = await vscode.workspace.fs.readFile(picked);
      const other = parseL5x(Buffer.from(bytes).toString("utf8"), picked.fsPath.split(/[\\/]/).pop());
      const otherRoutine =
        other.routines.byId[routine.id] ??
        other.routines.all.find(
          (candidate) =>
            candidate.name === routine.name &&
            candidate.programName === routine.programName &&
            candidate.aoiName === routine.aoiName,
        );
      if (!otherRoutine) {
        await vscode.window.showWarningMessage(`Selected file does not contain routine '${routine.name}'.`);
        return;
      }
      await ladderDiffEditor.open(diffRoutines(otherRoutine, routine));
    }),
    register("plc.compareLadderWithSnapshot", () =>
      vscode.window.showWarningMessage("No runtime snapshot is loaded to compare."),
    ),
    register("plc.toggleInstructionBreakpoint", (instructionId?: string) =>
      vscode.window.showInformationMessage(
        `Breakpoint toggle staged for ${instructionId ?? "selected instruction"}.`,
      ),
    ),
    register("plc.addTagWriteBreakpoint", async (payload?: PlcTreePayload) => {
      const tagName = payload?.type === "tag" ? payload.tag.name : undefined;
      const path = tagName ?? (await vscode.window.showInputBox({
        title: "Add PLC tag write breakpoint",
        prompt: "Pause where this tag is written/edited",
        placeHolder: "TagName or Program:Main.TagName",
      }));
      if (!path) return;
      deps.runtime.addTagBreakpoint(path, "write");
      await vscode.window.showInformationMessage(`PLC write breakpoint set for ${path}.`);
    }),
    register("plc.addTagChangeBreakpoint", async (payload?: PlcTreePayload) => {
      const tagName = payload?.type === "tag" ? payload.tag.name : undefined;
      const path = tagName ?? (await vscode.window.showInputBox({
        title: "Add PLC tag change breakpoint",
        prompt: "Pause when this tag value changes",
        placeHolder: "TagName or Program:Main.TagName",
      }));
      if (!path) return;
      deps.runtime.addTagBreakpoint(path, "change");
      await vscode.window.showInformationMessage(`PLC change breakpoint set for ${path}.`);
    }),
    register("plc.removeTagBreakpoint", async (payload?: PlcTreePayload) => {
      const tagName = payload?.type === "tag" ? payload.tag.name : undefined;
      const path = tagName ?? (await vscode.window.showInputBox({
        title: "Remove PLC tag breakpoints",
        prompt: "Remove all PLC tag breakpoints for this path",
        placeHolder: "TagName or Program:Main.TagName",
      }));
      if (!path) return;
      deps.runtime.removeTagBreakpoint(path);
      await vscode.window.showInformationMessage(`PLC tag breakpoints removed for ${path}.`);
    }),
    register("plc.startEmbeddedRuntime", async () => {
      const document = activeDocument(deps.documents);
      if (!document) {
        await vscode.window.showWarningMessage(
          "Open an L5X document before starting the embedded runtime.",
        );
        return;
      }
      await deps.runtime.startEmbedded(document);
    }),
    register("plc.connectExternalRuntime", () =>
      deps.runtime.connectExternal(getPlcConfiguration().runtimeExternalUrl),
    ),
    register("plc.disconnectRuntime", () => deps.runtime.disconnect()),
    register("plc.runtimeContinue", () => deps.runtime.continue()),
    register("plc.runtimePause", () => deps.runtime.pause()),
    register("plc.runtimeStepScan", () => deps.runtime.stepScan()),
    register("plc.runtimeStepTask", () => deps.runtime.step("task")),
    register("plc.runtimeStepProgram", () => deps.runtime.step("program")),
    register("plc.runtimeStepRoutine", () => deps.runtime.step("routine")),
    register("plc.runtimeStepRung", () => deps.runtime.step("rung")),
    register("plc.runtimeStepInstruction", () => deps.runtime.step("instruction")),
    register("plc.createRuntimeSnapshot", () =>
      vscode.window.showInformationMessage(
        "Runtime snapshots are exposed after runtime capability negotiation.",
      ),
    ),
    register("plc.restoreRuntimeSnapshot", () =>
      vscode.window.showInformationMessage(
        "Runtime snapshot restore is waiting on runtime capability negotiation.",
      ),
    ),
    register("plc.addTagTrace", () =>
      vscode.window.showInformationMessage(
        "Tag tracing is waiting on runtime capability negotiation.",
      ),
    ),
    register("plc.stageOnlineEdit", () =>
      vscode.window.showInformationMessage(
        "Online edit staging will use transaction-backed local edits.",
      ),
    ),
    register("plc.validateOnlineEdit", () =>
      vscode.window.showInformationMessage(
        "Online edit validation will route through the active runtime provider.",
      ),
    ),
    register("plc.applyOnlineEdit", () =>
      vscode.window.showInformationMessage(
        "Online edit apply is disabled until runtime capability negotiation supports it.",
      ),
    ),
    register("plc.rockwell.pairAgent", () => deps.rockwell.pair()),
    register("plc.rockwell.agentStatus", () => deps.rockwell.status()),
    register("plc.rockwell.browseControllers", () =>
      vscode.window.showInformationMessage(
        "Rockwell controller browsing is waiting on agent capability wiring.",
      ),
    ),
    register("plc.rockwell.uploadFromController", () =>
      vscode.window.showInformationMessage(
        "Rockwell upload is waiting on guarded artifact wiring.",
      ),
    ),
    register("plc.rockwell.prepareDownload", () =>
      vscode.window.showInformationMessage(
        "Rockwell download preparation is waiting on guarded artifact wiring.",
      ),
    ),
    register("plc.rockwell.confirmDownload", () =>
      vscode.window.showWarningMessage("No prepared Rockwell download is pending."),
    ),
    register("plc.rockwell.openArtifact", () =>
      vscode.window.showInformationMessage("Open artifact requires a selected Rockwell artifact."),
    ),
    register("plc.virtualLadder.set", (uri: vscode.Uri, content: string) =>
      deps.virtualLadder.set(uri, content),
    ),
    register("plc.createTask", async (payload?: PlcTreePayload) => {
      const document = payload && "document" in payload ? payload.document : activeDocument(deps.documents);
      if (!document) return;
      const name = await requiredIdentifierInput("Create task", "Task name");
      if (!name) return;
      const type = await vscode.window.showQuickPick(["CONTINUOUS", "PERIODIC", "EVENT"], {
        title: "Task type",
        placeHolder: "PERIODIC",
      });
      if (!type) return;
      const rate = type === "PERIODIC"
        ? await vscode.window.showInputBox({ title: "Create task", prompt: "Rate in ms", value: "10" })
        : undefined;
      if (type === "PERIODIC" && !rate) return;
      document.apply(
        createTaskCreateTransaction(document.uri.toString(), {
          name,
          type,
          rate,
          priority: "10",
          watchdog: "500",
          inhibited: "false",
        }),
      );
      deps.documents.markChanged(document);
      await refreshPlcDocumentWebviews(document);
    }),
    register("plc.createProgram", async (payload?: PlcTreePayload) => {
      const document = payload && "document" in payload ? payload.document : activeDocument(deps.documents);
      if (!document) return;
      const name = await requiredIdentifierInput("Create program", "Program name");
      if (!name) return;
      const createMain = await vscode.window.showQuickPick(["Create Main RLL routine", "Program only"], {
        title: "Create program",
        placeHolder: "Create Main RLL routine",
      });
      if (!createMain) return;
      const taskName = payload?.type === "task" ? payload.name : undefined;
      document.apply(
        createProgramCreateTransaction(
          document.uri.toString(),
          { name, mainRoutineName: createMain === "Create Main RLL routine" ? "Main" : undefined },
          taskName,
        ),
      );
      if (createMain === "Create Main RLL routine") {
        document.apply(
          createRoutineCreateTransaction(
            document.uri.toString(),
            { kind: "program", name },
            { name: "Main", type: "RLL" },
          ),
        );
      }
      deps.documents.markChanged(document);
      await refreshPlcDocumentWebviews(document);
    }),
    register("plc.createRoutine", async (payload?: PlcTreePayload | { payload?: PlcTreePayload }) => {
      const commandPayload = treePayload(payload);
      const document =
        commandPayload && "document" in commandPayload ? commandPayload.document : activeDocument(deps.documents);
      if (!document) return;
      const owner =
        commandPayload?.type === "program"
          ? { kind: "program" as const, name: commandPayload.program.name }
          : commandPayload?.type === "aoi"
            ? { kind: "aoi" as const, name: commandPayload.aoi.name }
            : undefined;
      if (!owner) {
        await vscode.window.showWarningMessage("Select a program or AOI before creating a routine.");
        return;
      }
      const name = await vscode.window.showInputBox({
        title: "Create routine",
        prompt: `Routine name for ${owner.name}`,
        validateInput: (value) =>
          value.trim().length === 0 || /\s/.test(value)
            ? "Routine name is required and cannot contain spaces."
            : undefined,
      });
      if (!name) return;
      const type = await vscode.window.showQuickPick(["RLL", "ST"], {
        title: "Routine type",
        placeHolder: "RLL",
      });
      if (!type) return;
      document.apply(
        createRoutineCreateTransaction(document.uri.toString(), owner, {
          name: name.trim(),
          type: type as "RLL" | "ST",
        }),
      );
      deps.documents.markChanged(document);
      await refreshPlcDocumentWebviews(document);
    }),
    register("plc.deleteRoutine", async (payload?: PlcTreePayload) => {
      if (payload?.type !== "routine") return;
      const answer = await vscode.window.showWarningMessage(
        `Delete routine '${payload.routine.name}'?`,
        { modal: true },
        "Delete",
      );
      if (answer !== "Delete") return;
      payload.document.apply(createRoutineDeleteTransaction(payload.document.uri.toString(), payload.routine));
      deps.documents.markChanged(payload.document);
      await refreshPlcDocumentWebviews(payload.document);
    }),
    register("plc.createTag", async (payload?: PlcTreePayload) => {
      const document = payload && "document" in payload ? payload.document : activeDocument(deps.documents);
      if (!document) return;
      const programName = payload?.type === "programTags" ? payload.program.name : undefined;
      const name = await vscode.window.showInputBox({
        title: "Create tag",
        prompt: programName ? `Tag name for ${programName}` : "Controller tag name",
        validateInput: (value) =>
          value.trim().length === 0 || /\s/.test(value)
            ? "Tag name is required and cannot contain spaces."
            : undefined,
      });
      if (!name) return;
      const dataType = await vscode.window.showInputBox({
        title: "Create tag",
        prompt: "Data type",
        value: "DINT",
      });
      if (!dataType) return;
      document.apply(
        createTagCreateTransaction(document.uri.toString(), {
          name: name.trim(),
          dataType: dataType.trim(),
          tagType: "Base",
          scope: programName ? "program" : "controller",
          programName,
          externalAccess: "Read/Write",
        }),
      );
      deps.documents.markChanged(document);
      await refreshPlcDocumentWebviews(document);
    }),
    register("plc.deleteTag", async (payload?: PlcTreePayload) => {
      if (payload?.type !== "tag" || payload.tag.readOnly) return;
      const answer = await vscode.window.showWarningMessage(
        `Delete tag '${payload.tag.name}'?`,
        { modal: true },
        "Delete",
      );
      if (answer !== "Delete") return;
      payload.document.apply(
        createTagDeleteTransaction(payload.document.uri.toString(), payload.tag.id, payload.tag),
      );
      deps.documents.markChanged(payload.document);
      await refreshPlcDocumentWebviews(payload.document);
    }),
    register("plc.createAoi", async (payload?: PlcTreePayload) => {
      const document = payload && "document" in payload ? payload.document : activeDocument(deps.documents);
      if (!document) return;
      const name = await requiredIdentifierInput("Create AOI", "AOI name");
      if (!name) return;
      const revision = await vscode.window.showInputBox({
        title: "Create AOI",
        prompt: "Revision",
        value: "1.0",
      });
      if (!revision) return;
      document.apply(createAoiCreateTransaction(document.uri.toString(), { name, revision }));
      deps.documents.markChanged(document);
      await refreshPlcDocumentWebviews(document);
    }),
    register("plc.createDataType", async (payload?: PlcTreePayload) => {
      const document = payload && "document" in payload ? payload.document : activeDocument(deps.documents);
      if (!document) return;
      const name = await requiredIdentifierInput("Create data type", "Data type name");
      if (!name) return;
      document.apply(
        createDataTypeCreateTransaction(document.uri.toString(), {
          name,
          family: "NoFamily",
          class: "User",
        }),
      );
      deps.documents.markChanged(document);
      await refreshPlcDocumentWebviews(document);
    }),
    register("plc.createModule", async (payload?: PlcTreePayload) => {
      const document = payload && "document" in payload ? payload.document : activeDocument(deps.documents);
      if (!document) return;
      const name = await requiredIdentifierInput("Create module", "Module name");
      if (!name) return;
      const catalogNumber = await vscode.window.showInputBox({
        title: "Create module",
        prompt: "Catalog number",
        value: "Generic",
      });
      if (!catalogNumber) return;
      document.apply(
        createModuleCreateTransaction(document.uri.toString(), {
          name,
          catalogNumber,
          major: "1",
          minor: "1",
          inhibited: "false",
        }),
      );
      deps.documents.markChanged(document);
      await refreshPlcDocumentWebviews(document);
    }),
  ];
}

async function requiredIdentifierInput(title: string, prompt: string): Promise<string | undefined> {
  const value = await vscode.window.showInputBox({
    title,
    prompt,
    validateInput: (input) =>
      input.trim().length === 0 || /\s/.test(input)
        ? `${prompt} is required and cannot contain spaces.`
        : undefined,
  });
  return value?.trim() || undefined;
}

async function pickL5xFile(): Promise<vscode.Uri | undefined> {
  const [picked] =
    (await vscode.window.showOpenDialog({
      canSelectMany: false,
      filters: { "L5X files": ["l5x"] },
    })) ?? [];
  return picked;
}

function activeDocument(documents: L5xDocumentStore) {
  const activeUri = vscode.window.activeTextEditor?.document.uri;
  if (activeUri) {
    const direct = documents.get(activeUri);
    if (direct) return direct;
  }
  return documents.all()[0];
}

function treePayload(input: PlcTreePayload | { payload?: PlcTreePayload } | undefined): PlcTreePayload | undefined {
  return input && "payload" in input ? input.payload : (input as PlcTreePayload | undefined);
}
