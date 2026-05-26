import * as vscode from "vscode";
import { L5xDocumentStore } from "../documents/l5xDocumentStore";
import { PlcTreeItem, type PlcTreePayload } from "./plcTreeItems";

export class PlcExplorerProvider implements vscode.TreeDataProvider<PlcTreeItem> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<
    PlcTreeItem | undefined | null | void
  >();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private readonly documents: L5xDocumentStore) {
    this.documents.onDidChangeDocument(() => this.refresh());
  }

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: PlcTreeItem): vscode.TreeItem {
    return element;
  }

  getDocumentTreeItem(uri: vscode.Uri): PlcTreeItem | undefined {
    const document = this.documents.get(uri);
    if (!document) return undefined;
    return new PlcTreeItem(
      document.uri.fsPath.split(/[\\/]/).pop() ?? document.uri.toString(),
      { type: "document", document },
      vscode.TreeItemCollapsibleState.Expanded,
    );
  }

  getChildren(element?: PlcTreeItem): PlcTreeItem[] {
    if (!element) {
      const documents = this.documents.all();
      if (documents.length === 0) {
        return [
          new PlcTreeItem(
            "No L5X projects open",
            { type: "empty" },
            vscode.TreeItemCollapsibleState.None,
          ),
        ];
      }
      return documents.map(
        (document) =>
          new PlcTreeItem(
            document.uri.fsPath.split(/[\\/]/).pop() ?? document.uri.toString(),
            { type: "document", document },
            vscode.TreeItemCollapsibleState.Expanded,
          ),
      );
    }

    return childrenFor(element.payload);
  }
}

function childrenFor(payload: PlcTreePayload): PlcTreeItem[] {
  switch (payload.type) {
    case "document":
      return [
        new PlcTreeItem(
          "Controller Tags",
          { type: "controllerTags", document: payload.document },
          vscode.TreeItemCollapsibleState.None,
        ),
        new PlcTreeItem(
          "Tasks",
          { type: "tasks", document: payload.document },
          vscode.TreeItemCollapsibleState.Collapsed,
        ),
        new PlcTreeItem(
          "Assets",
          { type: "assets", document: payload.document },
          vscode.TreeItemCollapsibleState.Collapsed,
        ),
        new PlcTreeItem(
          "I/O Configuration",
          { type: "modules", document: payload.document },
          vscode.TreeItemCollapsibleState.Collapsed,
        ),
      ];

    case "faultHandler": {
      const programName = payload.document.model.controller.majorFaultProgram;
      if (!programName) return [];
      const program = payload.document.model.programs.find((p) => p.name === programName);
      return program
        ? [
            new PlcTreeItem(
              programName,
              { type: "program", document: payload.document, program },
              program.routines.length > 0 || program.tags.length > 0
                ? vscode.TreeItemCollapsibleState.Collapsed
                : vscode.TreeItemCollapsibleState.None,
            ),
          ]
        : [new PlcTreeItem(programName, { type: "unsupported", document: payload.document, name: programName })];
    }
    case "powerUpHandler": {
      const programName = payload.document.model.controller.powerLossProgram;
      if (!programName) return [];
      const program = payload.document.model.programs.find((p) => p.name === programName);
      return program
        ? [
            new PlcTreeItem(
              programName,
              { type: "program", document: payload.document, program },
              program.routines.length > 0 || program.tags.length > 0
                ? vscode.TreeItemCollapsibleState.Collapsed
                : vscode.TreeItemCollapsibleState.None,
            ),
          ]
        : [new PlcTreeItem(programName, { type: "unsupported", document: payload.document, name: programName })];
    }
    case "tasks": {
      const items = payload.document.model.tasks.map((task) =>
        new PlcTreeItem(
          task.name,
          { type: "task", document: payload.document, name: task.name },
          task.programs.length > 0
            ? vscode.TreeItemCollapsibleState.Collapsed
            : vscode.TreeItemCollapsibleState.None,
        ),
      );
      items.push(
        new PlcTreeItem(
          "Fault Handler",
          { type: "faultHandler", document: payload.document },
          vscode.TreeItemCollapsibleState.Collapsed,
        ),
      );
      items.push(
        new PlcTreeItem(
          "Power-Up Handler",
          { type: "powerUpHandler", document: payload.document },
          vscode.TreeItemCollapsibleState.Collapsed,
        ),
      );
      items.push(
        new PlcTreeItem(
          "Unscheduled",
          { type: "unscheduled", document: payload.document },
          vscode.TreeItemCollapsibleState.Collapsed,
        ),
      );
      return items;
    }
    case "task": {
      const task = payload.document.model.tasks.find((item) => item.name === payload.name);
      return (task?.programs ?? []).map((programName) => {
        const program = payload.document.model.programs.find((item) => item.name === programName);
        return program
          ? new PlcTreeItem(
              programName,
              { type: "program", document: payload.document, program },
              program.routines.length > 0 || program.tags.length > 0
                ? vscode.TreeItemCollapsibleState.Collapsed
                : vscode.TreeItemCollapsibleState.None,
            )
          : new PlcTreeItem(
              programName,
              { type: "unsupported", document: payload.document, name: programName },
            );
      });
    }
    case "unscheduled": {
      const scheduled = new Set(payload.document.model.tasks.flatMap((t) => t.programs));
      return payload.document.model.programs
        .filter(
          (p) =>
            !scheduled.has(p.name) &&
            p.name !== payload.document.model.controller.majorFaultProgram &&
            p.name !== payload.document.model.controller.powerLossProgram,
        )
        .map(
          (program) =>
            new PlcTreeItem(
              program.name,
              { type: "program", document: payload.document, program },
              program.routines.length > 0 || program.tags.length > 0
                ? vscode.TreeItemCollapsibleState.Collapsed
                : vscode.TreeItemCollapsibleState.None,
            ),
        );
    }
    case "program": {
      const sortedRoutines = [...payload.program.routines].sort((a, b) => {
        const order = (name: string) => {
          if (name === payload.program.mainRoutineName) return 0;
          if (name === payload.program.faultRoutineName) return 1;
          return 2;
        };
        const diff = order(a.name) - order(b.name);
        return diff !== 0 ? diff : a.name.localeCompare(b.name);
      });
      return [
        new PlcTreeItem(
          "Parameters and Local Tags",
          { type: "programTags", document: payload.document, program: payload.program },
          vscode.TreeItemCollapsibleState.None,
        ),
        ...sortedRoutines.map(
          (routine) =>
            new PlcTreeItem(routine.name, {
              type: "routine",
              document: payload.document,
              program: payload.program,
              routine,
            }),
        ),
      ];
    }

    case "assets":
      return [
        new PlcTreeItem(
          "Add-On Instructions",
          { type: "aois", document: payload.document },
          vscode.TreeItemCollapsibleState.Collapsed,
        ),
        new PlcTreeItem(
          "Data Types",
          { type: "dataTypes", document: payload.document },
          vscode.TreeItemCollapsibleState.Collapsed,
        ),
      ];
    case "aois":
      return payload.document.model.aois.all.map(
        (aoi) =>
          new PlcTreeItem(
            aoi.name,
            { type: "aoi", document: payload.document, aoi },
            aoi.routines.length > 0
              ? vscode.TreeItemCollapsibleState.Collapsed
              : vscode.TreeItemCollapsibleState.None,
          ),
      );
    case "aoi":
      return payload.aoi.routines.map(
        (routine) =>
          new PlcTreeItem(routine.name, {
            type: "routine",
            document: payload.document,
            program: {
              id: payload.aoi.id,
              name: payload.aoi.name,
              routines: payload.aoi.routines,
              tags: [],
            },
            routine,
          }),
      );
    case "dataTypes":
      return [
        new PlcTreeItem(
          "User-Defined",
          { type: "dataTypeCategory", document: payload.document, category: "User-Defined" },
          vscode.TreeItemCollapsibleState.Collapsed,
        ),
        new PlcTreeItem(
          "Strings",
          { type: "dataTypeCategory", document: payload.document, category: "Strings" },
          vscode.TreeItemCollapsibleState.Collapsed,
        ),
        new PlcTreeItem(
          "Add-On-Defined",
          { type: "dataTypeCategory", document: payload.document, category: "Add-On-Defined" },
          vscode.TreeItemCollapsibleState.Collapsed,
        ),
        new PlcTreeItem(
          "Predefined",
          { type: "dataTypeCategory", document: payload.document, category: "Predefined" },
          vscode.TreeItemCollapsibleState.Collapsed,
        ),
        new PlcTreeItem(
          "Module-Defined",
          { type: "dataTypeCategory", document: payload.document, category: "Module-Defined" },
          vscode.TreeItemCollapsibleState.Collapsed,
        ),
      ];
    case "dataTypeCategory": {
      const all = payload.document.model.dataTypes.all;
      const filtered = all.filter((dt) => {
        const cls = dt.class?.toLowerCase() ?? "";
        const fam = dt.family?.toLowerCase() ?? "";
        switch (payload.category) {
          case "User-Defined":
            return cls === "user" && fam !== "stringfamily";
          case "Strings":
            return fam === "stringfamily" || cls === "string";
          case "Add-On-Defined":
            return cls === "addondefined" || cls === "add-on-defined";
          case "Predefined":
            return cls === "predefined";
          case "Module-Defined":
            return cls === "moduledefined" || cls === "module-defined";
          default:
            return false;
        }
      });
      return filtered.map(
        (dataType) =>
          new PlcTreeItem(
            dataType.name,
            { type: "dataType", document: payload.document, dataType },
            vscode.TreeItemCollapsibleState.None,
          ),
      );
    }
    case "modules":
      return payload.document.model.modules.map(
        (module) =>
          new PlcTreeItem(
            module.name,
            { type: "module", document: payload.document, module },
            vscode.TreeItemCollapsibleState.None,
          ),
      );
    default:
      return [];
  }
}
