import * as vscode from "vscode";
import type { PlcL5xDocument } from "../documents/l5xCustomDocument";
import type {
  AoiNode,
  DataTypeNode,
  ModuleNode,
  ProgramNode,
  RoutineNode,
  TagNode,
} from "../documents/l5xSerializer";

export type PlcTreeContext =
  | "workspace"
  | "document"
  | "controller"
  | "tasks"
  | "task"
  | "program"
  | "routine"
  | "tags-controller"
  | "tags-program"
  | "tag"
  | "datatypes"
  | "datatype"
  | "datatype-category"
  | "aois"
  | "aoi"
  | "modules"
  | "module"
  | "fault-handler"
  | "power-up-handler"
  | "assets"
  | "unscheduled"
  | "unsupported"
  | "empty";

export type PlcTreePayload =
  | { type: "workspace" }
  | { type: "document"; document: PlcL5xDocument }
  | { type: "controller"; document: PlcL5xDocument }
  | { type: "tasks"; document: PlcL5xDocument }
  | { type: "task"; document: PlcL5xDocument; name: string }
  | { type: "program"; document: PlcL5xDocument; program: ProgramNode }
  | { type: "routine"; document: PlcL5xDocument; program: ProgramNode; routine: RoutineNode }
  | { type: "controllerTags"; document: PlcL5xDocument }
  | { type: "programTags"; document: PlcL5xDocument; program: ProgramNode }
  | { type: "tag"; document: PlcL5xDocument; tag: TagNode }
  | { type: "dataTypes"; document: PlcL5xDocument }
  | { type: "dataTypeCategory"; document: PlcL5xDocument; category: string }
  | { type: "dataType"; document: PlcL5xDocument; dataType: DataTypeNode }
  | { type: "aois"; document: PlcL5xDocument }
  | { type: "aoi"; document: PlcL5xDocument; aoi: AoiNode }
  | { type: "modules"; document: PlcL5xDocument }
  | { type: "module"; document: PlcL5xDocument; module: ModuleNode }
  | { type: "faultHandler"; document: PlcL5xDocument }
  | { type: "powerUpHandler"; document: PlcL5xDocument }
  | { type: "assets"; document: PlcL5xDocument }
  | { type: "unscheduled"; document: PlcL5xDocument }
  | { type: "unsupported"; document: PlcL5xDocument; name: string }
  | { type: "empty" };

export class PlcTreeItem extends vscode.TreeItem {
  constructor(
    label: string,
    readonly payload: PlcTreePayload,
    collapsibleState: vscode.TreeItemCollapsibleState = vscode.TreeItemCollapsibleState.None,
  ) {
    super(label, collapsibleState);
    this.contextValue = contextValue(payload);
    this.iconPath = iconFor(payload);
    this.description = descriptionFor(payload);
  }
}

function contextValue(payload: PlcTreePayload): PlcTreeContext {
  switch (payload.type) {
    case "controllerTags":
      return "tags-controller";
    case "programTags":
      return "tags-program";
    case "dataTypes":
      return "datatypes";
    case "dataType":
      return "datatype";
    case "dataTypeCategory":
      return "datatype-category";
    case "faultHandler":
      return "fault-handler";
    case "powerUpHandler":
      return "power-up-handler";
    case "assets":
      return "assets";
    case "unscheduled":
      return "unscheduled";
    default:
      return payload.type as PlcTreeContext;
  }
}

function iconFor(payload: PlcTreePayload): vscode.ThemeIcon | undefined {
  switch (payload.type) {
    case "document":
      return new vscode.ThemeIcon(payload.document.isDirty ? "file-code" : "file");
    case "controller":
      return new vscode.ThemeIcon("server-environment");
    case "tasks":
    case "task":
      return new vscode.ThemeIcon("list-tree");
    case "program":
      return new vscode.ThemeIcon("symbol-namespace");
    case "routine":
      return new vscode.ThemeIcon("circuit-board");
    case "controllerTags":
    case "programTags":
    case "tag":
      return new vscode.ThemeIcon("symbol-variable");
    case "dataTypes":
    case "dataTypeCategory":
    case "dataType":
      return new vscode.ThemeIcon("symbol-structure");
    case "aois":
    case "aoi":
      return new vscode.ThemeIcon("symbol-method");
    case "modules":
    case "module":
      return new vscode.ThemeIcon("server-process");
    case "faultHandler":
      return new vscode.ThemeIcon("error");
    case "powerUpHandler":
      return new vscode.ThemeIcon("refresh");
    case "assets":
      return new vscode.ThemeIcon("package");
    case "unscheduled":
      return new vscode.ThemeIcon("question");
    case "unsupported":
      return new vscode.ThemeIcon("info");
    case "empty":
      return new vscode.ThemeIcon("info");
    default:
      return undefined;
  }
}

function descriptionFor(payload: PlcTreePayload): string | undefined {
  switch (payload.type) {
    case "document":
      return payload.document.isDirty
        ? "dirty"
        : `${payload.document.model.programs.length} programs`;
    case "controller":
      return payload.document.model.controller.processorType;
    case "tasks":
      return `${payload.document.model.tasks.length}`;
    case "task": {
      const task = payload.document.model.tasks.find((item) => item.name === payload.name);
      if (!task) return undefined;
      const type = task.type?.toLowerCase() ?? "";
      if (type === "periodic" && task.rate) {
        return `${task.rate} ms \u2022 ${task.programs.length} programs`;
      }
      if (type === "event") {
        return `Event \u2022 ${task.programs.length} programs`;
      }
      return `${task.programs.length} programs`;
    }
    case "program":
      return `${payload.program.routines.length} routines, ${payload.program.tags.length} tags`;
    case "routine":
      return payload.routine.type === "ST"
        ? `${payload.routine.type}, ${payload.routine.stLines.length} lines`
        : `${payload.routine.type}, ${payload.routine.rungs.length} rungs`;
    case "controllerTags":
      return `${payload.document.model.tags.controller.length}`;
    case "programTags":
      return `${payload.program.tags.length}`;
    case "tag":
      return payload.tag.dataType;
    case "dataTypes":
      return `${payload.document.model.dataTypes.all.length}`;
    case "dataTypeCategory": {
      const all = payload.document.model.dataTypes.all;
      const count = all.filter((dt) => dataTypeMatchesCategory(dt, payload.category)).length;
      return `${count}`;
    }
    case "dataType":
      return `${payload.dataType.members.length} members`;
    case "aois":
      return `${payload.document.model.aois.all.length}`;
    case "aoi":
      return `${payload.aoi.routines.length} routines, ${payload.aoi.parameters.length} params`;
    case "modules":
      return `${payload.document.model.modules.length}`;
    case "module":
      return payload.module.catalogNumber;
    case "faultHandler": {
      const name = payload.document.model.controller.majorFaultProgram;
      return name ? name : "none";
    }
    case "powerUpHandler": {
      const name = payload.document.model.controller.powerLossProgram;
      return name ? name : "none";
    }
    case "assets":
      return `${payload.document.model.aois.all.length} AOIs, ${payload.document.model.dataTypes.all.length} types`;
    case "unscheduled": {
      const scheduled = new Set(payload.document.model.tasks.flatMap((t) => t.programs));
      const count = payload.document.model.programs.filter(
        (p) =>
          !scheduled.has(p.name) &&
          p.name !== payload.document.model.controller.majorFaultProgram &&
          p.name !== payload.document.model.controller.powerLossProgram,
      ).length;
      return `${count}`;
    }
    default:
      return undefined;
  }
}

function dataTypeMatchesCategory(dt: DataTypeNode, category: string): boolean {
  const cls = dt.class?.toLowerCase() ?? "";
  const fam = dt.family?.toLowerCase() ?? "";
  switch (category) {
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
}
