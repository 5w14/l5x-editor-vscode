import { XMLBuilder, XMLParser } from "fast-xml-parser";

export interface PlcDiagnosticLike {
  code: string;
  message: string;
  severity: "error" | "warning" | "information";
}

export interface ParsedL5xDocument {
  id: string;
  sourceName: string;
  controller: ControllerNode;
  tasks: TaskNode[];
  programs: ProgramNode[];
  modules: ModuleNode[];
  routines: RoutineIndex;
  tags: TagIndex;
  dataTypes: DataTypeIndex;
  aois: AoiIndex;
  unsupportedTopLevel: string[];
  diagnostics: PlcDiagnosticLike[];
  raw: unknown[];
}

export interface ControllerNode {
  id: string;
  name: string;
  processorType?: string;
  revision?: string;
  majorFaultProgram?: string;
  powerLossProgram?: string;
}

export interface TaskNode {
  id: string;
  name: string;
  type?: string;
  rate?: string;
  priority?: string;
  watchdog?: string;
  inhibited?: string;
  programs: string[];
}

export interface ProgramNode {
  id: string;
  name: string;
  mainRoutineName?: string;
  faultRoutineName?: string;
  tags: TagNode[];
  routines: RoutineNode[];
}

export interface RoutineNode {
  id: string;
  name: string;
  type: string;
  programName?: string;
  aoiName?: string;
  rungs: RungNode[];
  stLines: StLineNode[];
}

export interface RungNode {
  id: string;
  number: string;
  text: string;
  rawPath: string;
}

export interface StLineNode {
  id: string;
  number: string;
  text: string;
}

export interface TagNode {
  id: string;
  name: string;
  tagType?: string;
  dataType: string;
  scope: "controller" | "program";
  programName?: string;
  aliasFor?: string;
  dimensions?: string;
  radix?: string;
  constant?: string;
  externalAccess?: string;
  value?: string;
  readOnly?: boolean;
  source?: "l5x" | "module";
}

export interface DataTypeNode {
  id: string;
  name: string;
  family?: string;
  class?: string;
  members: DataTypeMemberNode[];
}

export interface DataTypeMemberNode {
  name: string;
  dataType: string;
  dimensions?: string;
  radix?: string;
  hidden?: string;
  target?: string;
  bitNumber?: string;
  externalAccess?: string;
}

export interface AoiNode {
  id: string;
  name: string;
  revision?: string;
  mainRoutineName?: string;
  parameters: AoiParameterNode[];
  localTags: AoiLocalTagNode[];
  routines: RoutineNode[];
}

export interface AoiParameterNode {
  id: string;
  name: string;
  dataType: string;
  usage?: string;
  tagType?: string;
  radix?: string;
  required?: string;
  visible?: string;
  externalAccess?: string;
  dimensions?: string;
  description?: string;
}

export interface AoiLocalTagNode {
  id: string;
  name: string;
  dataType: string;
  radix?: string;
  externalAccess?: string;
  dimensions?: string;
  value?: string;
}

export interface ModuleNode {
  id: string;
  name: string;
  catalogNumber?: string;
  major?: string;
  minor?: string;
  inhibited?: string;
  majorFault?: string;
  ports: Array<{ id: string; address?: string; type?: string; upstream?: string }>;
}

export interface RoutineIndex {
  byId: Record<string, RoutineNode>;
  all: RoutineNode[];
}

export interface TagIndex {
  controller: TagNode[];
  programs: Record<string, TagNode[]>;
  all: TagNode[];
}

export interface DataTypeIndex {
  byName: Record<string, DataTypeNode>;
  all: DataTypeNode[];
}

export interface AoiIndex {
  byName: Record<string, AoiNode>;
  all: AoiNode[];
}

const parser = new XMLParser({
  ignoreAttributes: false,
  preserveOrder: true,
  trimValues: false,
  attributeNamePrefix: "",
});

const builder = new XMLBuilder({
  ignoreAttributes: false,
  preserveOrder: true,
  suppressEmptyNode: false,
  format: true,
  attributeNamePrefix: "",
  cdataPropName: "#cdata",
});

export function parseL5x(source: string, sourceName = "Project.l5x"): ParsedL5xDocument {
  const diagnostics: PlcDiagnosticLike[] = [];
  let raw: unknown[] = [];

  try {
    raw = parser.parse(source) as unknown[];
  } catch (error) {
    diagnostics.push({
      code: "l5x.parse.failed",
      severity: "error",
      message: error instanceof Error ? error.message : "Unable to parse L5X XML",
    });
  }

  const controllerElement = firstDescendant(raw, "Controller");
  const controllerAttrs = attributes(controllerElement);
  const controllerName = stringAttr(controllerAttrs, "Name", "Controller");
  const controller: ControllerNode = {
    id: stableId("controller", controllerName),
    name: controllerName,
    processorType: optionalStringAttr(controllerAttrs, "ProcessorType"),
    revision: optionalStringAttr(controllerAttrs, "MajorRev"),
    majorFaultProgram: optionalStringAttr(controllerAttrs, "MajorFaultProgram"),
    powerLossProgram: optionalStringAttr(controllerAttrs, "PowerLossProgram"),
  };

  const modulesContainers = childrenByName(controllerElement, "Modules");
  const controllerTags = parseTags(childrenByName(controllerElement, "Tags"), "controller");
  const tasks = parseTasks(childrenByName(controllerElement, "Tasks"));
  const programs = parsePrograms(childrenByName(controllerElement, "Programs"));
  const aois = parseAois(childrenByName(controllerElement, "AddOnInstructionDefinitions"));
  const allRoutines = [
    ...programs.flatMap((program) => program.routines),
    ...aois.all.flatMap((aoi) => aoi.routines),
  ];
  const dataTypes = parseDataTypes(childrenByName(controllerElement, "DataTypes"));
  const moduleDataTypes = parseModuleDataTypes(modulesContainers, dataTypes);
  const allDataTypes = [...dataTypes.all, ...moduleDataTypes];
  const modules = parseModules(modulesContainers);
  const moduleTags = parseModuleTags(modulesContainers, controllerTags);
  const unsupportedTopLevel = elementChildren(controllerElement)
    .map((child) => child.name)
    .filter(
      (name) =>
        ![
          "Tasks",
          "Programs",
          "Tags",
          "DataTypes",
          "AddOnInstructionDefinitions",
          "Modules",
          "CommPorts",
          "Trends",
        ].includes(name),
    );

  return {
    id: stableId("document", sourceName, controllerName),
    sourceName,
    controller,
    tasks,
    programs,
    modules,
    routines: {
      byId: Object.fromEntries(allRoutines.map((routine) => [routine.id, routine])),
      all: allRoutines,
    },
    tags: {
      controller: [...controllerTags, ...moduleTags],
      programs: Object.fromEntries(programs.map((program) => [program.name, program.tags])),
      all: [...controllerTags, ...moduleTags, ...programs.flatMap((program) => program.tags)],
    },
    dataTypes: { all: allDataTypes, byName: Object.fromEntries(allDataTypes.map((node) => [node.name, node])) },
    aois,
    unsupportedTopLevel,
    diagnostics,
    raw,
  };
}

export function exportL5x(document: ParsedL5xDocument): string {
  return document.raw.length > 0 ? builder.build(document.raw) : "";
}

export function updateLadderRungText(
  document: ParsedL5xDocument,
  routineId: string,
  rungId: string,
  text: string,
): ParsedL5xDocument {
  const routine = document.routines.byId[routineId];
  const rung = routine?.rungs.find((item) => item.id === rungId);
  if (!routine || !rung) return document;
  rung.text = text;

  const routineNode = findElement(
    document.raw,
    "Routine",
    (attrs) => stringAttr(attrs, "Name") === routine.name,
  );
  const rungNode = childrenByName(firstChild(routineNode, "RLLContent"), "Rung").find(
    (node) => stringAttr(attributes(node), "Number") === rung.number,
  );
  const textNode = firstChild(rungNode, "Text");
  if (textNode) setText(textNode, text);
  return document;
}

export function replaceLadderRoutineRungs(
  document: ParsedL5xDocument,
  routineId: string,
  rungTexts: string[],
): ParsedL5xDocument {
  const routine = document.routines.byId[routineId];
  if (!routine) return document;

  routine.rungs = rungTexts.map((text, index) => ({
    id: stableId("rung", routine.name, String(index)),
    number: String(index),
    text: normalizeRungText(text),
    rawPath: `/Routine[@Name='${routine.name}']/RLLContent/Rung[@Number='${index}']`,
  }));

  const routineNode = findElement(
    document.raw,
    "Routine",
    (attrs) => stringAttr(attrs, "Name") === routine.name,
  );
  const rllContentNode = firstChild(routineNode, "RLLContent");
  replaceElementChildren(
    rllContentNode,
    "Rung",
    routine.rungs.map((rung) => ({
      Rung: [{ Text: [{ "#text": rung.text }] }],
      ":@": { Number: rung.number, Type: "N" },
    })),
  );
  return document;
}

export function updateStructuredTextRoutine(
  document: ParsedL5xDocument,
  routineId: string,
  text: string,
): ParsedL5xDocument {
  const routine = document.routines.byId[routineId];
  if (!routine) return document;
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  routine.stLines = lines.map((line, index) => ({
    id: stableId("st-line", routine.name, String(index)),
    number: String(index),
    text: line,
  }));

  const routineNode = findElement(
    document.raw,
    "Routine",
    (attrs) => stringAttr(attrs, "Name") === routine.name,
  );
  const stContentNode = firstChild(routineNode, "STContent");
  replaceElementChildren(
    stContentNode,
    "Line",
    lines.map((line, index) => ({
      Line: [cdataNode(line)],
      ":@": { Number: String(index) },
    })),
  );
  return document;
}

export function addRoutineDefinition(
  document: ParsedL5xDocument,
  owner: { kind: "program" | "aoi"; name: string },
  routine: { name: string; type: "RLL" | "ST"; rungs?: RungNode[]; stLines?: StLineNode[] },
): ParsedL5xDocument {
  const ownerNode =
    owner.kind === "program"
      ? findElement(document.raw, "Program", (attrs) => stringAttr(attrs, "Name") === owner.name)
      : findElement(
          document.raw,
          "AddOnInstructionDefinition",
          (attrs) => stringAttr(attrs, "Name") === owner.name,
        );
  const ownerModel =
    owner.kind === "program"
      ? document.programs.find((program) => program.name === owner.name)
      : document.aois.all.find((aoi) => aoi.name === owner.name);
  if (!ownerNode || !ownerModel) return document;
  if (ownerModel.routines.some((item) => sameName(item.name, routine.name))) return document;

  const node: RoutineNode = {
    id: stableId("routine", owner.kind, owner.name, routine.name),
    name: routine.name,
    type: routine.type,
    programName: owner.kind === "program" ? owner.name : undefined,
    aoiName: owner.kind === "aoi" ? owner.name : undefined,
    rungs: routine.type === "RLL" ? (routine.rungs ?? defaultRungs(routine.name)) : [],
    stLines: routine.type === "ST" ? (routine.stLines ?? defaultStLines(routine.name)) : [],
  };
  ownerModel.routines.push(node);
  document.routines.all.push(node);
  document.routines.byId[node.id] = node;

  const routinesContainer = ensureChildContainer(ownerNode, "Routines");
  appendElementChild(routinesContainer, routineElement(node));
  return document;
}

export function deleteRoutineDefinition(
  document: ParsedL5xDocument,
  routineId: string,
): ParsedL5xDocument {
  const routine = document.routines.byId[routineId];
  if (!routine) return document;
  const owner =
    routine.programName
      ? document.programs.find((program) => program.name === routine.programName)
      : document.aois.all.find((aoi) => aoi.name === routine.aoiName);
  if (owner) owner.routines = owner.routines.filter((item) => item.id !== routineId);
  document.routines.all = document.routines.all.filter((item) => item.id !== routineId);
  delete document.routines.byId[routineId];

  const ownerNode = routine.programName
    ? findElement(document.raw, "Program", (attrs) => stringAttr(attrs, "Name") === routine.programName)
    : findElement(
        document.raw,
        "AddOnInstructionDefinition",
        (attrs) => stringAttr(attrs, "Name") === routine.aoiName,
      );
  const routinesContainer = firstChild(ownerNode, "Routines");
  removeElementChild(
    routinesContainer,
    "Routine",
    (attrs) => stringAttr(attrs, "Name") === routine.name,
  );
  return document;
}

export function addTaskDefinition(
  document: ParsedL5xDocument,
  task: Omit<TaskNode, "id" | "programs"> & { programs?: string[] },
): ParsedL5xDocument {
  if (document.tasks.some((item) => sameName(item.name, task.name))) return document;
  const node: TaskNode = {
    id: stableId("task", task.name),
    name: task.name,
    type: task.type,
    rate: task.rate,
    priority: task.priority,
    watchdog: task.watchdog,
    inhibited: task.inhibited,
    programs: task.programs ?? [],
  };
  document.tasks.push(node);
  appendElementChild(ensureControllerChildContainer(document, "Tasks"), {
    Task: node.programs.length > 0
      ? [{
          ScheduledPrograms: node.programs.map((programName) => ({
            ScheduledProgram: [],
            ":@": { Name: programName },
          })),
        }]
      : [],
    ":@": compactAttributes({
      Name: node.name,
      Type: node.type,
      Rate: node.rate,
      Priority: node.priority,
      Watchdog: node.watchdog,
      Inhibited: node.inhibited,
    }),
  });
  return document;
}

export function deleteTaskDefinition(document: ParsedL5xDocument, taskId: string): ParsedL5xDocument {
  const task = document.tasks.find((item) => item.id === taskId);
  if (!task) return document;
  document.tasks = document.tasks.filter((item) => item.id !== taskId);
  removeElementChild(
    firstChild(firstDescendant(document.raw, "Controller"), "Tasks"),
    "Task",
    (attrs) => stringAttr(attrs, "Name") === task.name,
  );
  return document;
}

export function addProgramDefinition(
  document: ParsedL5xDocument,
  program: Pick<ProgramNode, "name" | "mainRoutineName">,
  taskName?: string,
): ParsedL5xDocument {
  if (document.programs.some((item) => sameName(item.name, program.name))) return document;
  const node: ProgramNode = {
    id: stableId("program", program.name),
    name: program.name,
    mainRoutineName: program.mainRoutineName,
    tags: [],
    routines: [],
  };
  document.programs.push(node);
  document.tags.programs[node.name] = [];
  appendElementChild(ensureControllerChildContainer(document, "Programs"), {
    Program: [{ Tags: [] }, { Routines: [] }],
    ":@": compactAttributes({ Name: node.name, MainRoutineName: node.mainRoutineName }),
  });
  if (taskName) scheduleProgram(document, taskName, node.name);
  return document;
}

export function deleteProgramDefinition(
  document: ParsedL5xDocument,
  programId: string,
): ParsedL5xDocument {
  const program = document.programs.find((item) => item.id === programId);
  if (!program) return document;
  for (const routine of [...program.routines]) deleteRoutineDefinition(document, routine.id);
  document.programs = document.programs.filter((item) => item.id !== programId);
  delete document.tags.programs[program.name];
  document.tags.all = document.tags.all.filter((tag) => tag.programName !== program.name);
  for (const task of document.tasks) task.programs = task.programs.filter((name) => name !== program.name);
  removeProgramSchedules(document, program.name);
  removeElementChild(
    firstChild(firstDescendant(document.raw, "Controller"), "Programs"),
    "Program",
    (attrs) => stringAttr(attrs, "Name") === program.name,
  );
  return document;
}

export function addDataTypeDefinition(
  document: ParsedL5xDocument,
  dataType: Pick<DataTypeNode, "name" | "family" | "class">,
): ParsedL5xDocument {
  if (document.dataTypes.byName[dataType.name]) return document;
  const node: DataTypeNode = {
    id: stableId("datatype", dataType.name),
    name: dataType.name,
    family: dataType.family,
    class: dataType.class,
    members: [],
  };
  document.dataTypes.all.push(node);
  document.dataTypes.byName[node.name] = node;
  appendElementChild(ensureControllerChildContainer(document, "DataTypes"), {
    DataType: [{ Members: [] }],
    ":@": compactAttributes({ Name: node.name, Family: node.family, Class: node.class }),
  });
  return document;
}

export function deleteDataTypeDefinition(
  document: ParsedL5xDocument,
  name: string,
): ParsedL5xDocument {
  const dataType = document.dataTypes.byName[name];
  if (!dataType) return document;
  document.dataTypes.all = document.dataTypes.all.filter((item) => item.name !== name);
  delete document.dataTypes.byName[name];
  removeElementChild(
    firstChild(firstDescendant(document.raw, "Controller"), "DataTypes"),
    "DataType",
    (attrs) => stringAttr(attrs, "Name") === name,
  );
  return document;
}

export function addAoiDefinition(
  document: ParsedL5xDocument,
  aoi: Pick<AoiNode, "name" | "revision">,
): ParsedL5xDocument {
  if (document.aois.byName[aoi.name]) return document;
  const node: AoiNode = {
    id: stableId("aoi", aoi.name),
    name: aoi.name,
    revision: aoi.revision,
    parameters: [],
    localTags: [],
    routines: [],
  };
  document.aois.all.push(node);
  document.aois.byName[node.name] = node;
  appendElementChild(ensureControllerChildContainer(document, "AddOnInstructionDefinitions"), {
    AddOnInstructionDefinition: [{ Parameters: [] }, { LocalTags: [] }, { Routines: [] }],
    ":@": compactAttributes({ Name: node.name, Revision: node.revision }),
  });
  return document;
}

export function deleteAoiDefinition(document: ParsedL5xDocument, name: string): ParsedL5xDocument {
  const aoi = document.aois.byName[name];
  if (!aoi) return document;
  for (const routine of [...aoi.routines]) deleteRoutineDefinition(document, routine.id);
  document.aois.all = document.aois.all.filter((item) => item.name !== name);
  delete document.aois.byName[name];
  removeElementChild(
    firstChild(firstDescendant(document.raw, "Controller"), "AddOnInstructionDefinitions"),
    "AddOnInstructionDefinition",
    (attrs) => stringAttr(attrs, "Name") === name,
  );
  return document;
}

export function addModuleDefinition(
  document: ParsedL5xDocument,
  module: Pick<ModuleNode, "name" | "catalogNumber" | "major" | "minor" | "inhibited">,
): ParsedL5xDocument {
  if (document.modules.some((item) => sameName(item.name, module.name))) return document;
  const node: ModuleNode = {
    id: stableId("module", module.name),
    name: module.name,
    catalogNumber: module.catalogNumber,
    major: module.major,
    minor: module.minor,
    inhibited: module.inhibited,
    ports: [],
  };
  document.modules.push(node);
  appendElementChild(ensureControllerChildContainer(document, "Modules"), {
    Module: [{ Ports: [] }],
    ":@": compactAttributes({
      Name: node.name,
      CatalogNumber: node.catalogNumber,
      Major: node.major,
      Minor: node.minor,
      Inhibited: node.inhibited,
    }),
  });
  return document;
}

export function deleteModuleDefinition(document: ParsedL5xDocument, moduleId: string): ParsedL5xDocument {
  const module = document.modules.find((item) => item.id === moduleId);
  if (!module) return document;
  document.modules = document.modules.filter((item) => item.id !== moduleId);
  removeElementChild(
    firstChild(firstDescendant(document.raw, "Controller"), "Modules"),
    "Module",
    (attrs) => stringAttr(attrs, "Name") === module.name,
  );
  return document;
}

export function updateTagDefinition(
  document: ParsedL5xDocument,
  tagId: string,
  patch: Partial<
    Pick<
      TagNode,
      "name" | "tagType" | "dataType" | "aliasFor" | "dimensions" | "value" | "externalAccess" | "constant"
    >
  >,
): ParsedL5xDocument {
  const tag = document.tags.all.find((item) => item.id === tagId);
  if (!tag) return document;
  const previousName = tag.name;
  Object.assign(tag, patch);

  const tagNode = findElement(
    document.raw,
    "Tag",
    (attrs) => stringAttr(attrs, "Name") === previousName,
  );
  if (!tagNode) return document;

  const attrs = attributes(tagNode);
  if (patch.name !== undefined) attrs.Name = patch.name;
  if (patch.tagType !== undefined) attrs.TagType = patch.tagType;
  if (patch.dataType !== undefined) attrs.DataType = patch.dataType;
  if (patch.aliasFor !== undefined) attrs.AliasFor = patch.aliasFor;
  if (patch.dimensions !== undefined) attrs.Dimensions = patch.dimensions;
  if (patch.externalAccess !== undefined) attrs.ExternalAccess = patch.externalAccess;
  if (patch.constant !== undefined) attrs.Constant = patch.constant;
  if (patch.value !== undefined) {
    const dataNode = firstChild(tagNode, "Data");
    if (dataNode) setText(dataNode, patch.value);
  }
  return document;
}

export function addTagDefinition(document: ParsedL5xDocument, tag: Omit<TagNode, "id">): ParsedL5xDocument {
  const id = stableId("tag", tag.programName ?? "controller", tag.name);
  const tagNode: TagNode = { id, ...tag };
  if (tag.scope === "controller") document.tags.controller.push(tagNode);
  else document.tags.programs[tag.programName ?? ""]?.push(tagNode);
  document.tags.all.push(tagNode);

  const owner = tag.scope === "controller"
    ? firstDescendant(document.raw, "Controller")
    : findElement(document.raw, "Program", (attrs) => stringAttr(attrs, "Name") === tag.programName);
  const container = ensureChildContainer(owner, "Tags");
  appendElementChild(container, {
    Tag: tag.value ? [{ Data: [{ "#text": tag.value }], ":@": { Format: "Decorated" } }] : [],
    ":@": compactAttributes({
      Name: tag.name,
      TagType: tag.tagType,
      DataType: tag.dataType,
      Radix: tag.radix,
      ExternalAccess: tag.externalAccess,
      Constant: tag.constant,
    }),
  });
  return document;
}

export function deleteTagDefinition(document: ParsedL5xDocument, tagId: string): ParsedL5xDocument {
  const tag = document.tags.all.find((item) => item.id === tagId);
  if (!tag) return document;
  const tagIndex = document.tags.all.indexOf(tag);
  if (tagIndex >= 0) document.tags.all.splice(tagIndex, 1);
  if (tag.scope === "controller") {
    document.tags.controller = document.tags.controller.filter((t) => t.id !== tagId);
  } else if (tag.programName) {
    const programTags = document.tags.programs[tag.programName];
    if (programTags) {
      document.tags.programs[tag.programName] = programTags.filter((t) => t.id !== tagId);
    }
  }
  const owner = tag.scope === "controller"
    ? firstDescendant(document.raw, "Controller")
    : findElement(document.raw, "Program", (attrs) => stringAttr(attrs, "Name") === tag.programName);
  const tagsContainer = owner ? firstChild(owner, "Tags") : undefined;
  if (tagsContainer) {
    const elementEntry = Object.entries(tagsContainer).find(
      ([name, value]) => name !== ":@" && !name.startsWith("#") && Array.isArray(value),
    );
    if (elementEntry) {
      const children = elementEntry[1] as unknown[];
      const filtered = children.filter((child) => {
        if (!isRecord(child) || !Object.hasOwn(child, "Tag")) return true;
        const attrs = attributes(child);
        return stringAttr(attrs, "Name") !== tag.name;
      });
      if (filtered.length !== children.length) {
        children.length = 0;
        children.push(...filtered);
      }
    }
  }
  return document;
}

export function stableId(...parts: string[]): string {
  return parts
    .join(":")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function parseTasks(taskContainers: unknown[]): TaskNode[] {
  return taskContainers.flatMap((container) =>
    elementChildren(container)
      .filter((child) => child.name === "Task")
      .map((child) => {
        const attrs = attributes(child.node);
        return {
          id: stableId("task", stringAttr(attrs, "Name", "Task")),
          name: stringAttr(attrs, "Name", "Task"),
          type: optionalStringAttr(attrs, "Type"),
          rate: optionalStringAttr(attrs, "Rate"),
          priority: optionalStringAttr(attrs, "Priority"),
          watchdog: optionalStringAttr(attrs, "Watchdog"),
          inhibited: optionalStringAttr(attrs, "Inhibited"),
          programs: childrenByName(child.node, "ScheduledPrograms")
            .flatMap((scheduledProgramsNode) => elementChildren(scheduledProgramsNode))
            .filter((programRef) => programRef.name === "ScheduledProgram")
            .map((programRef) => stringAttr(attributes(programRef.node), "Name", ""))
            .filter(Boolean),
        };
      }),
  );
}

function parsePrograms(programContainers: unknown[]): ProgramNode[] {
  return programContainers.flatMap((container) =>
    elementChildren(container)
      .filter((child) => child.name === "Program")
      .map((child) => {
        const attrs = attributes(child.node);
        const name = stringAttr(attrs, "Name", "Program");
        return {
          id: stableId("program", name),
          name,
          mainRoutineName: optionalStringAttr(attrs, "MainRoutineName"),
          faultRoutineName: optionalStringAttr(attrs, "FaultRoutineName"),
          tags: parseTags(childrenByName(child.node, "Tags"), "program", name),
          routines: parseRoutines(childrenByName(child.node, "Routines"), name),
        };
      }),
  );
}

function parseRoutines(routineContainers: unknown[], programName?: string, aoiName?: string): RoutineNode[] {
  return routineContainers.flatMap((container) =>
    elementChildren(container)
      .filter((child) => child.name === "Routine")
      .map((child) => {
        const attrs = attributes(child.node);
        const name = stringAttr(attrs, "Name", "Routine");
        return {
          id: stableId("routine", aoiName ? "aoi" : "program", aoiName ?? programName ?? "controller", name),
          name,
          type: stringAttr(attrs, "Type", "RLL"),
          programName,
          aoiName,
          rungs: parseRungs(childrenByName(child.node, "RLLContent"), name),
          stLines: parseStLines(childrenByName(child.node, "STContent"), name),
        };
      }),
  );
}

function parseStLines(contentContainers: unknown[], routineName: string): StLineNode[] {
  return contentContainers.flatMap((container) =>
    elementChildren(container)
      .filter((child) => child.name === "Line")
      .map((child, index) => {
        const attrs = attributes(child.node);
        const number = stringAttr(attrs, "Number", String(index));
        return {
          id: stableId("st-line", routineName, number),
          number,
          text: textOf(child.node) ?? "",
        };
      }),
  );
}

function parseRungs(contentContainers: unknown[], routineName: string): RungNode[] {
  return contentContainers.flatMap((container) =>
    elementChildren(container)
      .filter((child) => child.name === "Rung")
      .map((child, index) => {
        const attrs = attributes(child.node);
        const number = stringAttr(attrs, "Number", String(index));
        return {
          id: stableId("rung", routineName, number),
          number,
          text: textOf(firstChild(child.node, "Text")) ?? "",
          rawPath: `/Routine[@Name='${routineName}']/RLLContent/Rung[@Number='${number}']`,
        };
      }),
  );
}

function parseTags(
  tagContainers: unknown[],
  scope: "controller" | "program",
  programName?: string,
): TagNode[] {
  return tagContainers.flatMap((container) =>
    elementChildren(container)
      .filter((child) => child.name === "Tag")
      .map((child) => {
        const attrs = attributes(child.node);
        const name = stringAttr(attrs, "Name", "Tag");
        return {
          id: stableId("tag", programName ?? "controller", name),
          name,
          tagType: optionalStringAttr(attrs, "TagType"),
          dataType: stringAttr(attrs, "DataType", "UNKNOWN"),
          scope,
          programName,
          aliasFor: optionalStringAttr(attrs, "AliasFor"),
          dimensions: optionalStringAttr(attrs, "Dimensions"),
          radix: optionalStringAttr(attrs, "Radix"),
          constant: optionalStringAttr(attrs, "Constant"),
          externalAccess: optionalStringAttr(attrs, "ExternalAccess"),
          value: textOf(firstChild(child.node, "Data")),
          source: "l5x" as const,
        };
      }),
  );
}

function parseModuleTags(containers: unknown[], existingTags: TagNode[]): TagNode[] {
  const existingNames = new Set(existingTags.map((tag) => tag.name.toLowerCase()));
  const tags: TagNode[] = [];
  for (const module of containers.flatMap((container) => elementChildren(container).filter((child) => child.name === "Module"))) {
    const moduleAttrs = attributes(module.node);
    const moduleName = stringAttr(moduleAttrs, "Name", "Module");
    const moduleAddressName = moduleTagAddressName(module.node, moduleAttrs);
    addModuleBaseTag(tags, existingNames, moduleName, moduleAttrs);
    const communications = firstChild(module.node, "Communications");
    const configTag = firstChild(communications, "ConfigTag");
    if (configTag) {
      addModuleTag(tags, existingNames, moduleName, "C", configTag);
      if (moduleAddressName) addModuleTag(tags, existingNames, moduleAddressName, "C", configTag);
    }
    for (const connection of childrenByName(firstChild(communications, "Connections"), "Connection")) {
      const connectionAttrs = attributes(connection);
      const inputSuffix = stringAttr(connectionAttrs, "InputTagSuffix", "I");
      const outputSuffix = stringAttr(connectionAttrs, "OutputTagSuffix", "O");
      const inputTag = firstChild(connection, "InputTag");
      const outputTag = firstChild(connection, "OutputTag");
      if (inputTag) {
        addModuleTag(tags, existingNames, moduleName, inputSuffix, inputTag);
        if (moduleAddressName) addModuleTag(tags, existingNames, moduleAddressName, inputSuffix, inputTag);
      }
      if (outputTag) {
        addModuleTag(tags, existingNames, moduleName, outputSuffix, outputTag);
        if (moduleAddressName) addModuleTag(tags, existingNames, moduleAddressName, outputSuffix, outputTag);
      }
    }
  }
  return tags;
}

function moduleTagAddressName(moduleNode: unknown, moduleAttrs: Record<string, unknown>): string | undefined {
  const parentModule = optionalStringAttr(moduleAttrs, "ParentModule");
  if (!parentModule) return undefined;
  const ports = childrenByName(moduleNode, "Ports").flatMap((portsNode) => childrenByName(portsNode, "Port"));
  const chassisPort = ports.find((port) => optionalStringAttr(attributes(port), "Type") === "ICP" && optionalStringAttr(attributes(port), "Address"));
  const address = chassisPort ? optionalStringAttr(attributes(chassisPort), "Address") : undefined;
  return address ? `${parentModule}:${address}` : undefined;
}

function addModuleBaseTag(tags: TagNode[], existingNames: Set<string>, moduleName: string, moduleAttrs: Record<string, unknown>): void {
  if (existingNames.has(moduleName.toLowerCase())) return;
  existingNames.add(moduleName.toLowerCase());
  tags.push({
    id: stableId("tag", "controller", moduleName, "module"),
    name: moduleName,
    tagType: "Module",
    dataType: "MODULE",
    scope: "controller",
    externalAccess: "Read Only",
    value: optionalStringAttr(moduleAttrs, "MajorFault"),
    readOnly: true,
    source: "module",
  });
}

function addModuleTag(tags: TagNode[], existingNames: Set<string>, moduleName: string, suffix: string, tagNode: unknown): void {
  const name = `${moduleName}:${suffix}`;
  if (existingNames.has(name.toLowerCase())) return;
  existingNames.add(name.toLowerCase());
  const structure = firstDescendant(childrenByName(tagNode, "Data"), "Structure");
  const dataType = optionalStringAttr(attributes(structure), "DataType") ?? "UNKNOWN";
  const access = optionalStringAttr(attributes(tagNode), "ExternalAccess");
  tags.push({
    id: stableId("tag", "controller", name, "module"),
    name,
    tagType: "Module",
    dataType,
    scope: "controller",
    externalAccess: access,
    value: textOf(firstChild(tagNode, "Data")),
    readOnly: true,
    source: "module",
  });
}

function parseModuleDataTypes(containers: unknown[], existing: DataTypeIndex): DataTypeNode[] {
  const byName = new Map(existing.all.map((type) => [type.name, type]));
  for (const structure of containers.flatMap((container) => [
    ...descendantsByName(container, "Structure"),
    ...descendantsByName(container, "StructureMember"),
  ])) {
    const typeName = optionalStringAttr(attributes(structure), "DataType");
    if (!typeName || byName.has(typeName)) continue;
    byName.set(typeName, {
      id: stableId("datatype", typeName),
      name: typeName,
      family: "Module-Defined",
      class: "Module",
      members: elementChildren(structure).flatMap((child) => moduleDataMember(child.name, child.node)),
    });
  }
  return [...byName.values()].filter((type) => !existing.byName[type.name]);
}

function moduleDataMember(name: string, node: unknown): DataTypeMemberNode[] {
  const attrs = attributes(node);
  if (name === "DataValueMember") return [{ name: stringAttr(attrs, "Name", "Member"), dataType: stringAttr(attrs, "DataType", "UNKNOWN"), radix: optionalStringAttr(attrs, "Radix"), externalAccess: "Read/Write" }];
  if (name === "ArrayMember") return [{ name: stringAttr(attrs, "Name", "Member"), dataType: stringAttr(attrs, "DataType", "UNKNOWN"), dimensions: optionalStringAttr(attrs, "Dimensions"), radix: optionalStringAttr(attrs, "Radix"), externalAccess: "Read/Write" }];
  if (name === "StructureMember") return [{ name: stringAttr(attrs, "Name", "Member"), dataType: stringAttr(attrs, "DataType", "UNKNOWN"), externalAccess: "Read/Write" }];
  return [];
}

function descendantsByName(node: unknown, name: string): unknown[] {
  return elementChildren(node).flatMap((child) => [child.name === name ? child.node : undefined, ...descendantsByName(child.node, name)].filter((item): item is unknown => item !== undefined));
}

function parseModules(containers: unknown[]): ModuleNode[] {
  return containers.flatMap((container) =>
    elementChildren(container)
      .filter((child) => child.name === "Module")
      .map((child) => {
        const attrs = attributes(child.node);
        const name = stringAttr(attrs, "Name", "Module");
        const ports = childrenByName(child.node, "Ports").flatMap((portsNode) =>
          elementChildren(portsNode)
            .filter((port) => port.name === "Port")
            .map((port) => {
              const portAttrs = attributes(port.node);
              return {
                id: stringAttr(portAttrs, "Id", ""),
                address: optionalStringAttr(portAttrs, "Address"),
                type: optionalStringAttr(portAttrs, "Type"),
                upstream: optionalStringAttr(portAttrs, "Upstream"),
              };
            }),
        );
        return {
          id: stableId("module", name),
          name,
          catalogNumber: optionalStringAttr(attrs, "CatalogNumber"),
          major: optionalStringAttr(attrs, "Major"),
          minor: optionalStringAttr(attrs, "Minor"),
          inhibited: optionalStringAttr(attrs, "Inhibited"),
          majorFault: optionalStringAttr(attrs, "MajorFault"),
          ports,
        };
      }),
  );
}

function parseDataTypes(containers: unknown[]): DataTypeIndex {
  const all = containers.flatMap((container) =>
    elementChildren(container)
      .filter((child) => child.name === "DataType")
      .map((child) => {
        const attrs = attributes(child.node);
        const name = stringAttr(attrs, "Name", "DataType");
        const members = childrenByName(child.node, "Members").flatMap((membersNode) =>
          elementChildren(membersNode)
            .filter((member) => member.name === "Member")
            .map((member) => {
              const memberAttrs = attributes(member.node);
              return {
                name: stringAttr(memberAttrs, "Name", "Member"),
                dataType: stringAttr(memberAttrs, "DataType", "UNKNOWN"),
                dimensions: optionalStringAttr(memberAttrs, "Dimension"),
                radix: optionalStringAttr(memberAttrs, "Radix"),
                hidden: optionalStringAttr(memberAttrs, "Hidden"),
                target: optionalStringAttr(memberAttrs, "Target"),
                bitNumber: optionalStringAttr(memberAttrs, "BitNumber"),
                externalAccess: optionalStringAttr(memberAttrs, "ExternalAccess"),
              };
            }),
        );
        return {
          id: stableId("datatype", name),
          name,
          family: optionalStringAttr(attrs, "Family"),
          class: optionalStringAttr(attrs, "Class"),
          members,
        };
      }),
  );
  return { all, byName: Object.fromEntries(all.map((node) => [node.name, node])) };
}

function parseAois(containers: unknown[]): AoiIndex {
  const all = containers.flatMap((container) =>
    elementChildren(container)
      .filter((child) => child.name === "AddOnInstructionDefinition")
      .map((child) => {
        const attrs = attributes(child.node);
        const name = stringAttr(attrs, "Name", "AOI");
        const parameters = parseAoiParameters(childrenByName(child.node, "Parameters"), name);
        const localTags = parseAoiLocalTags(childrenByName(child.node, "LocalTags"), name);
        const routines = parseRoutines(childrenByName(child.node, "Routines"), undefined, name);
        return {
          id: stableId("aoi", name),
          name,
          revision: optionalStringAttr(attrs, "Revision"),
          mainRoutineName: optionalStringAttr(attrs, "MainRoutineName"),
          parameters,
          localTags,
          routines,
        };
      }),
  );
  return { all, byName: Object.fromEntries(all.map((node) => [node.name, node])) };
}

function parseAoiParameters(containers: unknown[], aoiName: string): AoiParameterNode[] {
  return containers.flatMap((container) =>
    elementChildren(container)
      .filter((child) => child.name === "Parameter")
      .map((child) => {
        const attrs = attributes(child.node);
        const name = stringAttr(attrs, "Name", "Parameter");
        return {
          id: stableId("aoi", aoiName, "parameter", name),
          name,
          dataType: stringAttr(attrs, "DataType", "UNKNOWN"),
          usage: optionalStringAttr(attrs, "Usage"),
          tagType: optionalStringAttr(attrs, "TagType"),
          radix: optionalStringAttr(attrs, "Radix"),
          required: optionalStringAttr(attrs, "Required"),
          visible: optionalStringAttr(attrs, "Visible"),
          externalAccess: optionalStringAttr(attrs, "ExternalAccess"),
          dimensions: optionalStringAttr(attrs, "Dimensions"),
          description: textOf(firstChild(child.node, "Description")),
        };
      }),
  );
}

function parseAoiLocalTags(containers: unknown[], aoiName: string): AoiLocalTagNode[] {
  return containers.flatMap((container) =>
    elementChildren(container)
      .filter((child) => child.name === "LocalTag")
      .map((child) => {
        const attrs = attributes(child.node);
        const name = stringAttr(attrs, "Name", "LocalTag");
        return {
          id: stableId("aoi", aoiName, "local-tag", name),
          name,
          dataType: stringAttr(attrs, "DataType", "UNKNOWN"),
          radix: optionalStringAttr(attrs, "Radix"),
          externalAccess: optionalStringAttr(attrs, "ExternalAccess"),
          dimensions: optionalStringAttr(attrs, "Dimensions"),
          value: textOf(firstChild(child.node, "DefaultData")),
        };
      }),
  );
}

function firstDescendant(nodes: unknown[], name: string): unknown | undefined {
  for (const node of nodes) {
    if (isRecord(node) && Object.hasOwn(node, name)) return node;
    const found = elementChildren(node)
      .map((child) => firstDescendant([child.node], name))
      .find(Boolean);
    if (found) return found;
  }
  return undefined;
}

function findElement(
  nodes: unknown[],
  name: string,
  predicate: (attrs: Record<string, unknown>, node: unknown) => boolean,
): unknown | undefined {
  for (const node of nodes) {
    if (isRecord(node) && Object.hasOwn(node, name) && predicate(attributes(node), node))
      return node;
    const found = elementChildren(node)
      .map((child) => findElement([child.node], name, predicate))
      .find(Boolean);
    if (found) return found;
  }
  return undefined;
}

function childrenByName(node: unknown, name: string): unknown[] {
  return elementChildren(node)
    .filter((child) => child.name === name)
    .map((child) => child.node);
}

function firstChild(node: unknown, name: string): unknown | undefined {
  return childrenByName(node, name)[0];
}

function elementChildren(node: unknown): Array<{ name: string; node: unknown }> {
  if (!isRecord(node)) return [];
  const elementEntry = Object.entries(node).find(
    ([name, value]) => name !== ":@" && !name.startsWith("#") && Array.isArray(value),
  );
  if (!elementEntry) return [];
  const [, children] = elementEntry;
  const mapped = (children as unknown[])
    .map((child) => {
      if (!isRecord(child)) return undefined;
      const childName = Object.keys(child).find((name) => name !== ":@" && !name.startsWith("#"));
      return childName ? ({ name: childName, node: child as unknown } satisfies { name: string; node: unknown }) : undefined;
    })
    .filter((child) => child !== undefined);
  return mapped;
}

function attributes(node: unknown): Record<string, unknown> {
  if (!isRecord(node)) return {};
  const attrs = node[":@"];
  return isRecord(attrs) ? attrs : {};
}

function stringAttr(attrs: Record<string, unknown>, key: string, fallback = ""): string {
  const value = attrs[key];
  return value === undefined || value === null ? fallback : String(value);
}

function optionalStringAttr(attrs: Record<string, unknown>, key: string): string | undefined {
  const value = attrs[key];
  return value === undefined || value === null ? undefined : String(value);
}

function textOf(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  const parts: string[] = [];
  for (const value of Object.values(node)) {
    if (!Array.isArray(value)) continue;
    for (const entry of value) {
      if (isRecord(entry) && entry["#text"] !== undefined) parts.push(String(entry["#text"]));
    }
  }
  const joined = parts.join("");
  const trimmed = joined.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function setText(node: unknown, value: string): void {
  if (!isRecord(node)) return;
  for (const childList of Object.values(node)) {
    if (!Array.isArray(childList)) continue;
    const textNodes = childList.filter((entry) => isRecord(entry) && "#text" in entry) as Array<
      Record<string, unknown>
    >;
    const editableTextNode =
      textNodes.find((entry) => String(entry["#text"] ?? "").trim().length > 0) ?? textNodes[0];
    if (editableTextNode) {
      editableTextNode["#text"] = value;
      for (const textNode of textNodes) {
        if (textNode !== editableTextNode) textNode["#text"] = "";
      }
      return;
    }
    childList.unshift({ "#text": value });
    return;
  }
}

function cdataNode(value: string): Record<string, unknown> {
  return { "#cdata": [{ "#text": value }] };
}

function compactAttributes(attrs: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(attrs).filter((entry): entry is [string, string] => entry[1] !== undefined));
}

function routineElement(routine: RoutineNode): unknown {
  const content =
    routine.type === "ST"
      ? {
          STContent: routine.stLines.map((line) => ({
            Line: [cdataNode(line.text)],
            ":@": { Number: line.number },
          })),
        }
      : {
          RLLContent: routine.rungs.map((rung) => ({
            Rung: [{ Text: [{ "#text": rung.text }] }],
            ":@": { Number: rung.number, Type: "N" },
          })),
        };
  return {
    Routine: [content],
    ":@": { Name: routine.name, Type: routine.type },
  };
}

function defaultRungs(routineName: string): RungNode[] {
  return [{
    id: stableId("rung", routineName, "0"),
    number: "0",
    text: "NOP();",
    rawPath: `/Routine[@Name='${routineName}']/RLLContent/Rung[@Number='0']`,
  }];
}

function defaultStLines(routineName: string): StLineNode[] {
  return [{ id: stableId("st-line", routineName, "0"), number: "0", text: "" }];
}

function appendElementChild(node: unknown, child: unknown): void {
  if (!isRecord(node)) return;
  const elementEntry = Object.entries(node).find(
    ([name, value]) => name !== ":@" && !name.startsWith("#") && Array.isArray(value),
  );
  if (!elementEntry) return;
  (elementEntry[1] as unknown[]).push(child);
}

function ensureChildContainer(node: unknown, childName: string): unknown | undefined {
  const existing = firstChild(node, childName);
  if (existing) return existing;
  if (!isRecord(node)) return undefined;
  const elementEntry = Object.entries(node).find(
    ([name, value]) => name !== ":@" && !name.startsWith("#") && Array.isArray(value),
  );
  if (!elementEntry) return undefined;
  const child = { [childName]: [] };
  (elementEntry[1] as unknown[]).push(child);
  return child;
}

function ensureControllerChildContainer(document: ParsedL5xDocument, childName: string): unknown | undefined {
  return ensureChildContainer(firstDescendant(document.raw, "Controller"), childName);
}

function scheduleProgram(document: ParsedL5xDocument, taskName: string, programName: string): void {
  const task = document.tasks.find((item) => item.name === taskName);
  if (!task || task.programs.includes(programName)) return;
  task.programs.push(programName);
  const taskNode = findElement(document.raw, "Task", (attrs) => stringAttr(attrs, "Name") === taskName);
  appendElementChild(ensureChildContainer(taskNode, "ScheduledPrograms"), {
    ScheduledProgram: [],
    ":@": { Name: programName },
  });
}

function removeProgramSchedules(document: ParsedL5xDocument, programName: string): void {
  const tasksContainer = firstChild(firstDescendant(document.raw, "Controller"), "Tasks");
  for (const taskNode of childrenByName(tasksContainer, "Task")) {
    removeElementChild(
      firstChild(taskNode, "ScheduledPrograms"),
      "ScheduledProgram",
      (attrs) => stringAttr(attrs, "Name") === programName,
    );
  }
}

function removeElementChild(
  node: unknown,
  elementName: string,
  predicate: (attrs: Record<string, unknown>, node: unknown) => boolean,
): void {
  if (!isRecord(node)) return;
  const elementEntry = Object.entries(node).find(
    ([name, value]) => name !== ":@" && !name.startsWith("#") && Array.isArray(value),
  );
  if (!elementEntry) return;
  const children = elementEntry[1] as unknown[];
  const filtered = children.filter(
    (child) => !(isRecord(child) && Object.hasOwn(child, elementName) && predicate(attributes(child), child)),
  );
  children.length = 0;
  children.push(...filtered);
}

function sameName(left: string | undefined, right: string | undefined): boolean {
  return left?.trim().toUpperCase() === right?.trim().toUpperCase();
}

function normalizeRungText(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length === 0) return "NOP();";
  return trimmed.endsWith(";") ? trimmed : `${trimmed};`;
}

function replaceElementChildren(node: unknown, elementName: string, replacements: unknown[]): void {
  if (!isRecord(node)) return;
  const elementEntry = Object.entries(node).find(
    ([name, value]) => name !== ":@" && !name.startsWith("#") && Array.isArray(value),
  );
  if (!elementEntry) return;
  const [, children] = elementEntry;
  const childList = children as unknown[];
  const firstElementIndex = childList.findIndex(
    (child) => isRecord(child) && Object.keys(child).some((name) => name !== ":@" && !name.startsWith("#")),
  );
  const nextChildren = childList.filter(
    (child) => !(isRecord(child) && Object.prototype.hasOwnProperty.call(child, elementName)),
  );
  nextChildren.splice(firstElementIndex >= 0 ? firstElementIndex : nextChildren.length, 0, ...replacements);
  childList.length = 0;
  childList.push(...nextChildren);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
