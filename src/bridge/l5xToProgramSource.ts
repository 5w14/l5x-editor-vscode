import type {
  AoiDefinition,
  PlcConfiguration,
  PlcDataTypeRef,
  PlcRoutine,
  PlcTask,
  PouDefinition,
  ProgramInstance,
  ProgramSource as EngineProgramSource,
  UdtDefinition,
  VariableDeclaration,
} from "@plc-emulation/core";
import * as vscode from "vscode";
import type { ParsedL5xDocument } from "../documents/l5xSerializer";
import { stableId } from "../documents/l5xSerializer";
import { buildVirtualLadderUri, createEmptySourceMap, type PlcSourceMap } from "./sourceMap";
import { parseRuntimeInstructionTree, type AoiRuntimeDefinition } from "./rungInstructions";

export type ProgramSource = EngineProgramSource;

export interface UnsupportedRuntimeNode {
  id: string;
  kind: string;
  message: string;
}

export interface L5xRuntimeCompileResult {
  source: ProgramSource;
  sourceMap: PlcSourceMap;
  diagnostics: vscode.Diagnostic[];
  unsupported: UnsupportedRuntimeNode[];
}

export interface L5xRuntimeCompileOptions {
  restoreTagValues?: boolean;
}

export async function compileL5xToProgramSource(
  document: ParsedL5xDocument,
  cancellation: vscode.CancellationToken,
  documentUri?: vscode.Uri,
  options: L5xRuntimeCompileOptions = {},
): Promise<L5xRuntimeCompileResult> {
  const restoreTagValues = options.restoreTagValues ?? true;
  const sourceMap = createEmptySourceMap();
  const unsupported: UnsupportedRuntimeNode[] = [];
  const diagnostics: vscode.Diagnostic[] = [];
  const literalTags: VariableDeclaration[] = [];
  const literalTagByValue = new Map<string, string>();
  const aoiRuntimeDefinitions = Object.fromEntries(
    document.aois.all.map((aoi) => [
      aoi.name.toUpperCase(),
      {
        name: aoi.name,
        parameters: aoi.parameters.map((parameter) => ({
          name: parameter.name,
          bindable: isBindableAoiOperand(parameter),
        })),
      } satisfies AoiRuntimeDefinition,
    ]),
  );
  const literalTag = (literal: unknown): string => {
    const key = `${typeof literal}:${String(literal)}`;
    const existing = literalTagByValue.get(key);
    if (existing) return existing;
    const name = stableId("runtime", "literal", String(literal)).replace(/-/g, "_");
    literalTagByValue.set(key, name);
    literalTags.push({
      name,
      type: typeof literal === "boolean" ? "BOOL" : "REAL",
      initialValue: literal,
      constant: true,
      metadata: { generated: true, source: "aoi-literal" },
    });
    return name;
  };

  const programs = [];
  const callableRoutinePous: PouDefinition[] = [];
  for (const program of document.programs) {
    if (cancellation.isCancellationRequested) break;
    const rllRoutines = program.routines.filter((routine) => routine.type === "RLL");
    const routineNameToRuntimeId = routineRuntimeIdMap(rllRoutines);
    const mainRoutine = program.mainRoutineName
      ? rllRoutines.find((routine) => routine.name === program.mainRoutineName)
      : undefined;
    const scanRoutines = mainRoutine ? [mainRoutine] : rllRoutines;
    const callableRoutines = rllRoutines.filter((routine) => !scanRoutines.includes(routine));
    const routines = scanRoutines.map((routine) =>
      compileRoutineForRuntime({
        routine,
        ownerName: program.name,
        sourceMap,
        document,
        documentUri,
        aoiRuntimeDefinitions,
        literalTag,
        routineNameToRuntimeId,
      }),
    );
    if (callableRoutines.length > 0) {
      callableRoutinePous.push({
        id: stableId("runtime-callable-routines", program.id),
        name: `${program.name} Callable Routines`,
        kind: "function",
        interface: {},
        body: {
          language: "ld",
          routines: callableRoutines.map((routine) =>
            compileRoutineForRuntime({
              routine,
              ownerName: program.name,
              sourceMap,
              document,
              documentUri,
              aoiRuntimeDefinitions,
              literalTag,
              routineNameToRuntimeId,
            }),
          ),
        },
        metadata: { programName: program.name, source: "callable-routines" },
      });
    }
    programs.push({ id: stableId("runtime-program", program.id), name: program.name, routines });
  }

  const aois = document.aois.all.map((aoi): AoiDefinition => {
    const rllRoutines = aoi.routines.filter((routine) => routine.type === "RLL");
    const routineNameToRuntimeId = routineRuntimeIdMap(rllRoutines);
    const mainRoutine = aoi.mainRoutineName
      ? rllRoutines.find((routine) => routine.name === aoi.mainRoutineName)
      : undefined;
    const executableRoutines = mainRoutine ? [mainRoutine] : rllRoutines;
    const callableRoutines = rllRoutines.filter((routine) => !executableRoutines.includes(routine));
    if (callableRoutines.length > 0) {
      callableRoutinePous.push({
        id: stableId("runtime-callable-routines", aoi.id),
        name: `${aoi.name} Callable Routines`,
        kind: "function",
        interface: {},
        body: {
          language: "ld",
          routines: callableRoutines.map((routine) =>
            compileRoutineForRuntime({
              routine,
              ownerName: aoi.name,
              sourceMap,
              document,
              documentUri,
              aoiRuntimeDefinitions,
              literalTag,
              routineNameToRuntimeId,
            }),
          ),
        },
        metadata: { aoiName: aoi.name, source: "callable-routines" },
      });
    }
    return {
      id: stableId("runtime-aoi", aoi.id),
      name: aoi.name,
      parameters: aoi.parameters.map((parameter) => ({
        name: parameter.name,
        type: tagType(parameter.dataType, parameter.dimensions, document),
        direction: aoiDirection(parameter.usage),
        required: parameter.required?.toLowerCase() === "true" && isBindableAoiOperand(parameter),
        defaultValue: defaultValueForTagType(
          tagType(parameter.dataType, parameter.dimensions, document),
          document,
        ),
      })),
      localTags: aoi.localTags.map((tag) => {
        const type = tagType(tag.dataType, tag.dimensions, document);
        return {
          name: tag.name,
          type,
          initialValue: restoreTagValues
            ? valueFromL5xText(tag.value, type, document)
            : defaultValueForTagType(type, document),
          metadata: { radix: tag.radix, externalAccess: tag.externalAccess },
        };
      }),
      routines: executableRoutines.map((routine) =>
        compileRoutineForRuntime({
          routine,
          ownerName: aoi.name,
          sourceMap,
          document,
          documentUri,
          aoiRuntimeDefinitions,
          literalTag,
          routineNameToRuntimeId,
        }),
      ),
      metadata: { revision: aoi.revision },
    };
  });

  for (const routine of document.routines.all) {
    if (routine.type !== "RLL") {
      unsupported.push({
        id: routine.id,
        kind: "routine",
        message: `Routine ${routine.name} type ${routine.type} is editable but not executable in the MVP bridge.`,
      });
    }
  }

  for (const item of unsupported) {
    diagnostics.push(
      new vscode.Diagnostic(
        new vscode.Range(0, 0, 0, 1),
        item.message,
        vscode.DiagnosticSeverity.Warning,
      ),
    );
  }

  const source: ProgramSource = {
    id: stableId("program-source", document.id),
    name: document.controller.name,
    tags: [
      ...document.tags.all.map((tag) => {
        const type = tagType(tag.dataType, tag.dimensions, document);
        return {
          name: tag.name,
          type,
          initialValue: restoreTagValues
            ? (tag.source === "module" && tag.dataType === "MODULE"
              ? { MajorFault: tag.value?.toLowerCase() === "true" }
              : valueFromL5xText(tag.value, type, document))
            : defaultValueForTagType(type, document),
          constant: tag.constant?.toLowerCase() === "true",
          metadata: { scope: tag.scope, programName: tag.programName, source: tag.source },
        };
      }),
      ...literalTags,
    ],
    udts: document.dataTypes.all.map(
      (dataType): UdtDefinition => ({
        name: dataType.name,
        members: Object.fromEntries(
          dataType.members
            .filter((member) => member.hidden?.toLowerCase() !== "true")
            .map((member) => [
              member.name,
              {
                name: member.name,
                type: tagType(member.dataType, member.dimensions, document),
                initialValue: defaultValueForTagType(
                  tagType(member.dataType, member.dimensions, document),
                  document,
                ),
                metadata: {
                  radix: member.radix,
                  target: member.target,
                  bitNumber: member.bitNumber,
                },
              } satisfies VariableDeclaration,
            ]),
        ),
        metadata: { family: dataType.family, class: dataType.class },
      }),
    ),
    aois,
    pous: callableRoutinePous,
    programs,
    configuration: buildRuntimeConfiguration(document),
    metadata: { controller: document.controller.name, importer: "l5x-vscode-extension" },
  };

  return { source, sourceMap, diagnostics, unsupported };
}

function compileRoutineForRuntime(options: {
  routine: ParsedL5xDocument["routines"]["all"][number];
  ownerName: string;
  sourceMap: PlcSourceMap;
  document: ParsedL5xDocument;
  documentUri?: vscode.Uri;
  aoiRuntimeDefinitions: Record<string, AoiRuntimeDefinition>;
  literalTag: (literal: unknown) => string;
  routineNameToRuntimeId?: Map<string, string>;
}): PlcRoutine {
  const {
    routine,
    ownerName,
    sourceMap,
    document,
    documentUri,
    aoiRuntimeDefinitions,
    routineNameToRuntimeId,
  } = options;
  const rungs = routine.rungs.map((rung) => {
    const runtimeId = stableId("runtime-rung", routine.id, rung.id);
    const instructions = parseRuntimeInstructionTree({
      routineId: routine.id,
      rungId: rung.id,
      rungNumber: rung.number,
      sourceName: `${ownerName}/${routine.name}`,
      text: rung.text,
      aoiDefinitions: aoiRuntimeDefinitions,
      literalTag: (literal) => options.literalTag(literal),
    });
    resolveRoutineCallTargets(instructions, routineNameToRuntimeId);
    sourceMap.rungToRuntime[rung.id] = runtimeId;
    for (const instruction of flattenInstructions(instructions)) {
      const sourceUri =
        documentUri && buildVirtualLadderUri(documentUri, document, routine, rung, instruction.id);
      sourceMap.instructionToSource[instruction.id] = {
        uri: sourceUri?.toString() ?? "",
        kind: "instruction",
        id: instruction.id,
        label: `${routine.name} rung ${rung.number}`,
        range: {
          startLine: Math.max(0, Number(rung.number) || 0),
          startCharacter: Math.max(0, (instruction.source?.column ?? 1) - 1),
          endLine: Math.max(0, Number(rung.number) || 0),
          endCharacter: Math.max(1, instruction.source?.column ?? 1),
        },
      };
      sourceMap.sourceToInstruction[sourceUri?.toString() ?? instruction.id] = [instruction.id];
    }
    return {
      id: runtimeId,
      number: Number.isFinite(Number(rung.number)) ? Number(rung.number) : undefined,
      name: `Rung ${rung.number}`,
      instructions,
      metadata: { l5xRungId: rung.id, text: rung.text },
    };
  });
  return {
    id: stableId("runtime-routine", routine.id),
    name: routine.name,
    language: "ladder",
    rungs,
  };
}

function routineRuntimeIdMap(
  routines: Array<ParsedL5xDocument["routines"]["all"][number]>,
): Map<string, string> {
  return new Map(routines.map((routine) => [routine.name, stableId("runtime-routine", routine.id)]));
}

function resolveRoutineCallTargets(
  instructions: ReturnType<typeof parseRuntimeInstructionTree>,
  routineNameToRuntimeId: Map<string, string> | undefined,
): void {
  if (!routineNameToRuntimeId) return;
  for (const instruction of instructions) {
    if ((instruction.opcode === "jsr" || instruction.opcode === "for") && isRecord(instruction.args)) {
      const target = instruction.args.routine;
      if (typeof target === "string") {
        const runtimeId = routineNameToRuntimeId.get(target);
        if (runtimeId) instruction.args.routine = runtimeId;
      }
    }
    resolveRoutineCallTargets(instruction.children ?? [], routineNameToRuntimeId);
  }
}

function buildRuntimeConfiguration(document: ParsedL5xDocument): PlcConfiguration | undefined {
  if (document.tasks.length === 0) return undefined;
  const tasks = document.tasks.map(
    (task): PlcTask => ({
      id: stableId("runtime-task", task.id),
      name: task.name,
      kind: taskKind(task.type),
      priority: numericAttribute(task.priority) ?? 10,
      periodMs: numericAttribute(task.rate),
      watchdogMs: numericAttribute(task.watchdog),
      inhibited: booleanAttribute(task.inhibited),
    }),
  );
  const programs: ProgramInstance[] = [];
  for (const task of document.tasks) {
    const taskId = stableId("runtime-task", task.id);
    for (const programName of task.programs) {
      const program = document.programs.find((candidate) => candidate.name === programName);
      programs.push({
        id: stableId("runtime-program-instance", task.id, programName),
        name: programName,
        program: program ? stableId("runtime-program", program.id) : programName,
        task: taskId,
      });
    }
  }
  return {
    id: stableId("runtime-configuration", document.id),
    name: `${document.controller.name} Configuration`,
    resources: [
      {
        id: stableId("runtime-resource", document.controller.id),
        name: document.controller.name,
        tasks,
        programs,
      },
    ],
    globalVariables: [],
  };
}

function taskKind(type: string | undefined): PlcTask["kind"] {
  const normalized = type?.toLowerCase();
  if (normalized === "periodic") return "periodic";
  if (normalized === "event") return "event";
  return "continuous";
}

function numericAttribute(value: string | undefined): number | undefined {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : undefined;
}

function booleanAttribute(value: string | undefined): boolean | undefined {
  if (value === undefined) return undefined;
  return value.toLowerCase() === "true" || value.toLowerCase() === "yes" || value === "1";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function tagType(
  dataType: string,
  dimensions: string | undefined,
  document: ParsedL5xDocument,
): PlcDataTypeRef {
  const baseType = baseTagType(dataType, document);
  const parsedDimensions = parseDimensions(dimensions);
  if (parsedDimensions.length === 0) return baseType;
  return { kind: "array", elementType: baseType, dimensions: parsedDimensions };
}

function baseTagType(dataType: string, document: ParsedL5xDocument): PlcDataTypeRef {
  const normalized = dataType.toUpperCase();
  if (normalized === "BIT") return "BOOL";
  if (
    [
      "BOOL",
      "SINT",
      "INT",
      "DINT",
      "LINT",
      "USINT",
      "UINT",
      "UDINT",
      "ULINT",
      "REAL",
      "LREAL",
      "STRING",
      "WSTRING",
      "TIME",
      "DATE",
      "TOD",
      "DT",
      "TIMER",
      "COUNTER",
      "CONTROL",
    ].includes(normalized)
  )
    return normalized as PlcDataTypeRef;
  if (document.dataTypes.byName[dataType]) return { kind: "udt", name: dataType };
  return { kind: "vendor", name: dataType };
}

function parseDimensions(dimensions: string | undefined): Array<{ lower: number; upper: number }> {
  if (!dimensions?.trim()) return [];
  return dimensions
    .split(/[,\s]+/)
    .map((item) => Number(item.trim()))
    .filter((item) => Number.isFinite(item) && item > 0)
    .map((length) => ({ lower: 0, upper: length - 1 }));
}

function valueFromL5xText(
  raw: string | undefined,
  type: PlcDataTypeRef | undefined,
  document: ParsedL5xDocument,
): unknown {
  if (!raw?.trim()) return defaultValueForTagType(type, document);
  const text = raw.trim();
  if (type === "BOOL") return text === "1" || text.toLowerCase() === "true";
  if (type === "STRING" || type === "WSTRING") return text;
  if (typeof type === "string") {
    const numeric = Number(text);
    if (Number.isFinite(numeric)) return numeric;
  }
  if (type && typeof type === "object" && type.kind === "array") {
    const parsed = parseL5kArray(text);
    return parsed ? shapeL5kArray(parsed.flat(Infinity), type.dimensions) : defaultValueForTagType(type, document);
  }
  return defaultValueForTagType(type, document);
}

function parseL5kArray(text: string): unknown[] | undefined {
  try {
    const normalized = text.replace(/\s+/g, "");
    if (!/^\[.*\]$/.test(normalized)) return undefined;
    return JSON.parse(normalized) as unknown[];
  } catch {
    return undefined;
  }
}

function shapeL5kArray(values: unknown[], dimensions: Array<{ lower: number; upper: number }>, depth = 0, offset = { value: 0 }): unknown[] {
  const dimension = dimensions[depth];
  if (!dimension) return values;
  const length = Math.max(0, dimension.upper - dimension.lower + 1);
  return Array.from({ length }, () => {
    if (depth === dimensions.length - 1) return values[offset.value++];
    return shapeL5kArray(values, dimensions, depth + 1, offset);
  });
}

function defaultValueForTagType(
  type: PlcDataTypeRef | undefined,
  document: ParsedL5xDocument,
): unknown {
  if (!type) return undefined;
  if (type === "BOOL") return false;
  if (type === "TIMER") return { PRE: 0, ACC: 0, EN: false, TT: false, DN: false };
  if (type === "COUNTER")
    return { PRE: 0, ACC: 0, CU: false, CD: false, DN: false, OV: false, UN: false };
  if (type === "CONTROL")
    return { LEN: 0, POS: 0, EN: false, EU: false, DN: false, EM: false, ER: false };
  if (type === "STRING" || type === "WSTRING") return "";
  if (typeof type === "string") return 0;
  if (type.kind === "array") return defaultArrayValue(type.elementType, type.dimensions, document);
  if (type.kind === "udt") {
    const dataType = document.dataTypes.byName[type.name];
    if (!dataType) return {};
    return Object.fromEntries(
      dataType.members
        .filter((member) => member.hidden?.toLowerCase() !== "true")
        .map((member) => {
          const memberType = tagType(member.dataType, member.dimensions, document);
          return [member.name, defaultValueForTagType(memberType, document)];
        }),
    );
  }
  if (type.kind === "struct")
    return Object.fromEntries(
      Object.entries(type.members).map(([name, member]) => [
        name,
        member.value ?? member.initialValue ?? defaultValueForTagType(member.type, document),
      ]),
    );
  return 0;
}

function aoiDirection(usage: string | undefined): "input" | "output" | "inout" {
  const normalized = usage?.toLowerCase();
  if (normalized === "output") return "output";
  if (normalized === "inout") return "inout";
  return "input";
}

function isBindableAoiOperand(parameter: {
  name: string;
  usage?: string;
  visible?: string;
}): boolean {
  const name = parameter.name.toLowerCase();
  if (name === "enablein" || name === "enableout") return false;
  if (parameter.visible?.toLowerCase() === "false" || parameter.visible?.toLowerCase() === "no")
    return false;
  return parameter.usage?.toLowerCase() !== "output";
}

function defaultArrayValue(
  elementType: PlcDataTypeRef,
  dimensions: Array<{ lower: number; upper: number }>,
  document: ParsedL5xDocument,
  depth = 0,
): unknown[] {
  const dimension = dimensions[depth] ?? { lower: 0, upper: -1 };
  const length = Math.max(0, dimension.upper - dimension.lower + 1);
  return Array.from({ length }, () =>
    depth === dimensions.length - 1
      ? defaultValueForTagType(elementType, document)
      : defaultArrayValue(elementType, dimensions, document, depth + 1),
  );
}

function flattenInstructions(
  instructions: ReturnType<typeof parseRuntimeInstructionTree>,
): ReturnType<typeof parseRuntimeInstructionTree> {
  return instructions.flatMap((instruction) => [
    instruction,
    ...flattenInstructions(instruction.children ?? []),
  ]);
}
