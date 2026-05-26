import type { ParsedL5xDocument, RoutineNode, TagNode } from "./l5xSerializer";
import {
  addAoiDefinition,
  addDataTypeDefinition,
  addModuleDefinition,
  addProgramDefinition,
  addRoutineDefinition,
  addTagDefinition,
  addTaskDefinition,
  deleteAoiDefinition,
  deleteDataTypeDefinition,
  deleteModuleDefinition,
  deleteProgramDefinition,
  deleteRoutineDefinition,
  deleteTagDefinition,
  deleteTaskDefinition,
  stableId,
  replaceLadderRoutineRungs,
  updateLadderRungText,
  updateStructuredTextRoutine,
  updateTagDefinition,
} from "./l5xSerializer";

export interface PlcSourceRef {
  uri: string;
  kind: "document" | "routine" | "rung" | "instruction" | "tag";
  id: string;
  label?: string;
}

export interface L5xEditTransaction {
  id: string;
  label: string;
  source: "ladder" | "tag" | "xml" | "runtime" | "rockwell";
  apply(document: ParsedL5xDocument): ParsedL5xDocument;
  invert(document: ParsedL5xDocument): ParsedL5xDocument;
  affectedSources: PlcSourceRef[];
}

export function createRungTextTransaction(
  documentUri: string,
  routineId: string,
  rungId: string,
  before: string,
  after: string,
): L5xEditTransaction {
  return {
    id: stableId("tx", documentUri, routineId, rungId, before, after),
    label: "Edit rung text",
    source: "ladder",
    affectedSources: [{ uri: documentUri, kind: "rung", id: rungId }],
    apply: (document) => updateLadderRungText(document, routineId, rungId, after),
    invert: (document) => updateLadderRungText(document, routineId, rungId, before),
  };
}

export function createRungTextsTransaction(
  documentUri: string,
  routineId: string,
  changes: Array<{ rungId: string; before: string; after: string }>,
  label = "Edit rung text",
): L5xEditTransaction {
  return {
    id: stableId(
      "tx",
      documentUri,
      routineId,
      changes.map((change) => `${change.rungId}:${change.before}:${change.after}`).join("\n"),
    ),
    label,
    source: "ladder",
    affectedSources: changes.map((change) => ({
      uri: documentUri,
      kind: "rung",
      id: change.rungId,
    })),
    apply: (document) =>
      changes.reduce(
        (current, change) => updateLadderRungText(current, routineId, change.rungId, change.after),
        document,
      ),
    invert: (document) =>
      [...changes]
        .reverse()
        .reduce(
          (current, change) =>
            updateLadderRungText(current, routineId, change.rungId, change.before),
          document,
        ),
  };
}

export function createRoutineRungsTransaction(
  documentUri: string,
  routineId: string,
  before: string[],
  after: string[],
  label = "Edit ladder routine",
): L5xEditTransaction {
  return {
    id: stableId("tx", documentUri, routineId, before.join("\n"), after.join("\n")),
    label,
    source: "ladder",
    affectedSources: [{ uri: documentUri, kind: "routine", id: routineId }],
    apply: (document) => replaceLadderRoutineRungs(document, routineId, after),
    invert: (document) => replaceLadderRoutineRungs(document, routineId, before),
  };
}

export function createRoutineCreateTransaction(
  documentUri: string,
  owner: { kind: "program" | "aoi"; name: string },
  routine: { name: string; type: "RLL" | "ST" },
): L5xEditTransaction {
  const routineId = stableId("routine", owner.kind, owner.name, routine.name);
  return {
    id: stableId("tx", documentUri, "create-routine", owner.kind, owner.name, routine.name),
    label: "Create routine",
    source: "ladder",
    affectedSources: [{ uri: documentUri, kind: "routine", id: routineId }],
    apply: (document) => addRoutineDefinition(document, owner, routine),
    invert: (document) => deleteRoutineDefinition(document, routineId),
  };
}

export function createTaskCreateTransaction(
  documentUri: string,
  task: { name: string; type?: string; rate?: string; priority?: string; watchdog?: string; inhibited?: string },
): L5xEditTransaction {
  const taskId = stableId("task", task.name);
  return {
    id: stableId("tx", documentUri, "create-task", task.name),
    label: "Create task",
    source: "xml",
    affectedSources: [{ uri: documentUri, kind: "document", id: taskId }],
    apply: (document) => addTaskDefinition(document, task),
    invert: (document) => deleteTaskDefinition(document, taskId),
  };
}

export function createProgramCreateTransaction(
  documentUri: string,
  program: { name: string; mainRoutineName?: string },
  taskName?: string,
): L5xEditTransaction {
  const programId = stableId("program", program.name);
  return {
    id: stableId("tx", documentUri, "create-program", taskName ?? "unscheduled", program.name),
    label: "Create program",
    source: "xml",
    affectedSources: [{ uri: documentUri, kind: "document", id: programId }],
    apply: (document) => addProgramDefinition(document, program, taskName),
    invert: (document) => deleteProgramDefinition(document, programId),
  };
}

export function createDataTypeCreateTransaction(
  documentUri: string,
  dataType: { name: string; family?: string; class?: string },
): L5xEditTransaction {
  return {
    id: stableId("tx", documentUri, "create-datatype", dataType.name),
    label: "Create data type",
    source: "xml",
    affectedSources: [{ uri: documentUri, kind: "document", id: stableId("datatype", dataType.name) }],
    apply: (document) => addDataTypeDefinition(document, dataType),
    invert: (document) => deleteDataTypeDefinition(document, dataType.name),
  };
}

export function createAoiCreateTransaction(
  documentUri: string,
  aoi: { name: string; revision?: string },
): L5xEditTransaction {
  return {
    id: stableId("tx", documentUri, "create-aoi", aoi.name),
    label: "Create AOI",
    source: "xml",
    affectedSources: [{ uri: documentUri, kind: "document", id: stableId("aoi", aoi.name) }],
    apply: (document) => addAoiDefinition(document, aoi),
    invert: (document) => deleteAoiDefinition(document, aoi.name),
  };
}

export function createModuleCreateTransaction(
  documentUri: string,
  module: { name: string; catalogNumber?: string; major?: string; minor?: string; inhibited?: string },
): L5xEditTransaction {
  const moduleId = stableId("module", module.name);
  return {
    id: stableId("tx", documentUri, "create-module", module.name),
    label: "Create module",
    source: "xml",
    affectedSources: [{ uri: documentUri, kind: "document", id: moduleId }],
    apply: (document) => addModuleDefinition(document, module),
    invert: (document) => deleteModuleDefinition(document, moduleId),
  };
}

export function createRoutineDeleteTransaction(
  documentUri: string,
  routine: RoutineNode,
): L5xEditTransaction {
  const owner = routine.programName
    ? { kind: "program" as const, name: routine.programName }
    : { kind: "aoi" as const, name: routine.aoiName ?? "" };
  return {
    id: stableId("tx", documentUri, "delete-routine", routine.id),
    label: "Delete routine",
    source: "ladder",
    affectedSources: [{ uri: documentUri, kind: "routine", id: routine.id }],
    apply: (document) => deleteRoutineDefinition(document, routine.id),
    invert: (document) =>
      addRoutineDefinition(document, owner, {
        name: routine.name,
        type: routine.type === "ST" ? "ST" : "RLL",
        rungs: routine.rungs.map((rung) => ({ ...rung })),
        stLines: routine.stLines.map((line) => ({ ...line })),
      }),
  };
}

export function createTagPatchTransaction(
  documentUri: string,
  tagId: string,
  before: Record<string, string | undefined>,
  after: Record<string, string | undefined>,
): L5xEditTransaction {
  return {
    id: stableId("tx", documentUri, tagId, JSON.stringify(before), JSON.stringify(after)),
    label: "Edit tag definition",
    source: "tag",
    affectedSources: [{ uri: documentUri, kind: "tag", id: tagId }],
    apply: (document) => updateTagDefinition(document, tagId, after),
    invert: (document) => updateTagDefinition(document, tagId, before),
  };
}

export function createTagCreateTransaction(
  documentUri: string,
  tag: Omit<TagNode, "id">,
): L5xEditTransaction {
  return {
    id: stableId("tx", documentUri, "create-tag", tag.programName ?? "controller", tag.name),
    label: "Create tag",
    source: "tag",
    affectedSources: [{ uri: documentUri, kind: "tag", id: tag.name }],
    apply: (document) => addTagDefinition(document, tag),
    invert: (document) => document,
  };
}

export function createTagDeleteTransaction(
  documentUri: string,
  tagId: string,
  tag: TagNode,
): L5xEditTransaction {
  return {
    id: stableId("tx", documentUri, "delete-tag", tagId),
    label: "Delete tag",
    source: "tag",
    affectedSources: [{ uri: documentUri, kind: "tag", id: tagId }],
    apply: (document) => deleteTagDefinition(document, tagId),
    invert: (document) => addTagDefinition(document, tag),
  };
}

export function createStructuredTextTransaction(
  documentUri: string,
  routineId: string,
  before: string,
  after: string,
): L5xEditTransaction {
  return {
    id: stableId("tx", documentUri, routineId, before, after),
    label: "Edit structured text routine",
    source: "ladder",
    affectedSources: [{ uri: documentUri, kind: "routine", id: routineId }],
    apply: (document) => updateStructuredTextRoutine(document, routineId, after),
    invert: (document) => updateStructuredTextRoutine(document, routineId, before),
  };
}

export class EditTransactionHistory {
  private readonly undoStack: L5xEditTransaction[] = [];
  private readonly redoStack: L5xEditTransaction[] = [];

  push(transaction: L5xEditTransaction): void {
    this.undoStack.push(transaction);
    this.redoStack.length = 0;
  }

  undo(document: ParsedL5xDocument): ParsedL5xDocument | undefined {
    const transaction = this.undoStack.pop();
    if (!transaction) return undefined;
    this.redoStack.push(transaction);
    return transaction.invert(document);
  }

  redo(document: ParsedL5xDocument): ParsedL5xDocument | undefined {
    const transaction = this.redoStack.pop();
    if (!transaction) return undefined;
    this.undoStack.push(transaction);
    return transaction.apply(document);
  }

  clear(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }
}
