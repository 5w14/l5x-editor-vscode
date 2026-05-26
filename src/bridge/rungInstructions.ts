import { stableId } from "../documents/l5xSerializer";

const engineOpcodes = new Set([
  "xic",
  "xio",
  "ote",
  "otl",
  "otu",
  "ons",
  "osr",
  "osf",
  "ton",
  "tof",
  "tp",
  "ctu",
  "ctd",
  "ctud",
  "res",
  "sr",
  "rs",
  "equ",
  "neq",
  "gt",
  "ge",
  "lt",
  "le",
  "add",
  "sub",
  "mul",
  "div",
  "mod",
  "mov",
  "sel",
  "mux",
  "min",
  "max",
  "limit",
  "series",
  "branch",
  "parallel",
  "function.call",
  "fb.call",
  "jsr",
  "sbr",
  "ret",
  "fault",
  "nop",
]);

export interface ParsedRungInstruction {
  id: string;
  mnemonic: string;
  opcode: string;
  operands: string[];
  args: unknown;
  path: string;
  start: number;
  end: number;
}

export interface RuntimeInstructionNode {
  id: string;
  opcode: string;
  args: unknown;
  children?: RuntimeInstructionNode[];
  source?: {
    sourceName?: string;
    line?: number;
    column?: number;
    path?: string;
  };
  metadata?: Record<string, unknown>;
}

export function parseRungInstructions(options: {
  routineId: string;
  rungId: string;
  rungNumber?: string;
  text: string;
}): ParsedRungInstruction[] {
  const instructions: ParsedRungInstruction[] = [];
  collectInstructions(stripTerminator(options.text), "", options, instructions);
  return instructions;
}

export function parseRuntimeInstructionTree(options: {
  routineId: string;
  rungId: string;
  rungNumber?: string;
  sourceName?: string;
  text: string;
  aoiDefinitions?: Record<string, AoiRuntimeDefinition>;
  literalTag?: (
    literal: unknown,
    context: { instructionPath: string; parameterName: string },
  ) => string;
}): RuntimeInstructionNode[] {
  return parseInstructionNodes(stripTerminator(options.text), "", options);
}

export interface AoiRuntimeDefinition {
  name: string;
  parameters: Array<{ name: string; bindable?: boolean }>;
}

function collectInstructions(
  text: string,
  path: string,
  options: { routineId: string; rungId: string; rungNumber?: string },
  output: ParsedRungInstruction[],
): void {
  for (const node of parseSegments(text, path)) {
    if (node.kind === "instruction") {
      output.push(toParsedInstruction(node, options));
    } else {
      collectInstructions(node.text.slice(1, -1), node.path, options, output);
    }
  }
}

function parseInstructionNodes(
  text: string,
  path: string,
  options: {
    routineId: string;
    rungId: string;
    rungNumber?: string;
    sourceName?: string;
    aoiDefinitions?: Record<string, AoiRuntimeDefinition>;
    literalTag?: (
      literal: unknown,
      context: { instructionPath: string; parameterName: string },
    ) => string;
  },
): RuntimeInstructionNode[] {
  const nodes: RuntimeInstructionNode[] = [];
  for (const segment of parseSegments(text, path)) {
    if (segment.kind === "instruction") {
      const parsed = toParsedInstruction(segment, options);
      nodes.push({
        id: parsed.id,
        opcode: parsed.opcode,
        args: parsed.args,
        source: {
          sourceName: options.sourceName,
          line: rungLine(options.rungNumber),
          column: segment.start + 1,
          path: `${options.routineId}/${options.rungId}/${parsed.path}`,
        },
        metadata: {
          mnemonic: parsed.mnemonic,
          operands: parsed.operands,
          rungId: options.rungId,
          rungNumber: options.rungNumber,
        },
      });
    } else {
      const children = branchLaneNodes(segment, options);
      if (children.length > 0) {
        nodes.push({
          id: stableId(
            "runtime-instruction",
            options.routineId,
            options.rungId,
            segment.path,
            "branch",
          ),
          opcode: "branch",
          args: {},
          children,
          source: {
            sourceName: options.sourceName,
            line: rungLine(options.rungNumber),
            column: segment.start + 1,
            path: `${options.routineId}/${options.rungId}/${segment.path}`,
          },
          metadata: {
            rungId: options.rungId,
            rungNumber: options.rungNumber,
          },
        });
      }
    }
  }
  return nodes;
}

type Segment =
  | {
      kind: "instruction";
      path: string;
      mnemonic: string;
      operands: string[];
      start: number;
      end: number;
    }
  | { kind: "branch"; path: string; text: string; start: number; end: number };

function branchLaneNodes(
  segment: Extract<Segment, { kind: "branch" }>,
  options: {
    routineId: string;
    rungId: string;
    rungNumber?: string;
    sourceName?: string;
    aoiDefinitions?: Record<string, AoiRuntimeDefinition>;
    literalTag?: (
      literal: unknown,
      context: { instructionPath: string; parameterName: string },
    ) => string;
  },
): RuntimeInstructionNode[] {
  return splitTopLevelCommas(segment.text.slice(1, -1)).flatMap((lane, laneIndex) => {
    const lanePath = joinPath(segment.path, `l${laneIndex}`);
    const laneChildren = parseInstructionNodes(lane, lanePath, options);
    if (laneChildren.length <= 1) return laneChildren;
    return [{
      id: stableId("runtime-instruction", options.routineId, options.rungId, lanePath, "series"),
      opcode: "series",
      args: {},
      children: laneChildren,
      source: {
        sourceName: options.sourceName,
        line: rungLine(options.rungNumber),
        column: segment.start + 1,
        path: `${options.routineId}/${options.rungId}/${lanePath}`,
      },
      metadata: { rungId: options.rungId, rungNumber: options.rungNumber },
    }];
  });
}

function splitTopLevelCommas(text: string): string[] {
  const lanes: string[] = [];
  let start = 0;
  let parens = 0;
  let brackets = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === "(") parens++;
    else if (char === ")") parens = Math.max(0, parens - 1);
    else if (char === "[") brackets++;
    else if (char === "]") brackets = Math.max(0, brackets - 1);
    else if (char === "," && parens === 0 && brackets === 0) {
      lanes.push(text.slice(start, index));
      start = index + 1;
    }
  }
  lanes.push(text.slice(start));
  return lanes.map((lane) => lane.trim()).filter(Boolean);
}

function parseSegments(text: string, path: string): Segment[] {
  const segments: Segment[] = [];
  let index = 0;
  let ordinal = 0;
  while (index < text.length) {
    const char = text[index];
    if (/\s/.test(char ?? "")) {
      index++;
      continue;
    }

    if (char === "[") {
      const end = findBalancedEnd(text, index, "[", "]");
      if (end > index) {
        segments.push({
          kind: "branch",
          path: joinPath(path, `b${ordinal++}`),
          text: text.slice(index, end + 1),
          start: index,
          end,
        });
        index = end + 1;
        continue;
      }
    }

    const match = /^([A-Z][A-Z0-9_]*)\(([^()]*)\)/i.exec(text.slice(index));
    if (match) {
      const operands = splitOperands(match[2] ?? "");
      segments.push({
        kind: "instruction",
        path: joinPath(path, `i${ordinal++}`),
        mnemonic: match[1]?.toUpperCase() ?? "UNKNOWN",
        operands,
        start: index,
        end: index + match[0].length,
      });
      index += match[0].length;
      continue;
    }

    index++;
  }
  return segments;
}

function toParsedInstruction(
  instruction: Extract<Segment, { kind: "instruction" }>,
  options: {
    routineId: string;
    rungId: string;
    rungNumber?: string;
    aoiDefinitions?: Record<string, AoiRuntimeDefinition>;
    literalTag?: (
      literal: unknown,
      context: { instructionPath: string; parameterName: string },
    ) => string;
  },
): ParsedRungInstruction {
  const aoi = options.aoiDefinitions?.[instruction.mnemonic];
  const opcode = aoi ? "fb.call" : opcodeForMnemonic(instruction.mnemonic);
  return {
    id: stableId(
      "runtime-instruction",
      options.routineId,
      options.rungId,
      instruction.path,
      instruction.mnemonic,
    ),
    mnemonic: instruction.mnemonic,
    opcode,
    operands: instruction.operands,
    args: aoi
      ? aoiOperandsToArgs(aoi, instruction.operands, instruction.path, options.literalTag)
      : operandsToArgs(opcode, instruction.operands, instruction.mnemonic),
    path: instruction.path,
    start: instruction.start,
    end: instruction.end,
  };
}

function aoiOperandsToArgs(
  aoi: AoiRuntimeDefinition,
  operands: string[],
  instructionPath: string,
  literalTag:
    | ((literal: unknown, context: { instructionPath: string; parameterName: string }) => string)
    | undefined,
): unknown {
  const [instance, ...values] = operands;
  const parameters: Record<string, string> = {};
  const bindable = aoi.parameters.filter((parameter) => parameter.bindable !== false);
  for (const [index, parameter] of bindable.entries()) {
    const value = numberOrLiteral(values[index]);
    if (value === undefined) continue;
    parameters[parameter.name] =
      typeof value === "string"
        ? value
        : (literalTag?.(value, { instructionPath, parameterName: parameter.name }) ??
          String(value));
  }
  return { definition: aoi.name, instance, parameters };
}

function opcodeForMnemonic(mnemonic: string): string {
  const opcode = mnemonic.toLowerCase();
  if (opcode === "move") return "mov";
  if (opcode === "clr") return "mov";
  if (opcode === "eq") return "equ";
  if (opcode === "ne") return "neq";
  if (opcode === "grt") return "gt";
  if (opcode === "les") return "lt";
  if (opcode === "geq") return "ge";
  if (opcode === "leq") return "le";
  return opcode;
}

function operandsToArgs(opcode: string, operands: string[], mnemonic = opcode): unknown {
  const [first, second, third] = operands;
  if (mnemonic.toLowerCase() === "clr") {
    return { source: 0, dest: first };
  }
  if (["xic", "xio", "ote", "otl", "otu", "ons", "osr", "osf", "res"].includes(opcode)) {
    return { tag: first };
  }
  if (["ton", "tof", "tp", "ctu", "ctd"].includes(opcode)) {
    return { tag: first, pre: numberOrLiteral(second), preset: numberOrLiteral(second) };
  }
  if (["mov", "move"].includes(opcode)) {
    return { source: numberOrLiteral(first), dest: second };
  }
  if (opcode === "clr") {
    return { source: 0, dest: first };
  }
  if (["add", "sub", "mul", "div", "mod"].includes(opcode)) {
    return { a: numberOrLiteral(first), b: numberOrLiteral(second), dest: third };
  }
  if (["cop", "cps", "fll"].includes(opcode)) {
    return { source: numberOrLiteral(first), dest: second, length: numberOrLiteral(third) };
  }
  if (opcode === "concat") {
    return { sourceA: first, sourceB: second, dest: third };
  }
  if (["cos"].includes(opcode)) {
    return { source: numberOrLiteral(first), dest: second };
  }
  if (opcode === "cpt") {
    return { dest: first, expression: second };
  }
  if (opcode === "limit") {
    return {
      min: numberOrLiteral(first),
      value: numberOrLiteral(second),
      max: numberOrLiteral(third),
    };
  }
  if (opcode === "btd") {
    return {
      source: numberOrLiteral(first),
      sourceBit: numberOrLiteral(second),
      dest: third,
      destBit: numberOrLiteral(operands[3]),
      length: numberOrLiteral(operands[4]),
    };
  }
  if (opcode === "dcs") {
    return {
      control: first,
      function: second,
      inputType: third,
      discrepancyTime: numberOrLiteral(operands[3]),
      resetType: operands[4],
      restartType: operands[5],
      channelA: operands[6],
      channelB: operands[7],
      status: operands[8],
      output: operands[9],
    };
  }
  if (["equ", "neq", "ge", "gt", "le", "lt"].includes(opcode)) {
    return { a: numberOrLiteral(first), b: numberOrLiteral(second) };
  }
  if (opcode === "jsr") {
    return { routine: first };
  }
  if (opcode === "for") {
    return {
      routine: first,
      index: second,
      initial: numberOrLiteral(third),
      terminal: numberOrLiteral(operands[3]),
      step: numberOrLiteral(operands[4]),
    };
  }
  if (opcode === "jmp" || opcode === "lbl") {
    return { label: first };
  }
  if (opcode === "gsv") {
    return { class: first, instance: second, attribute: third, dest: operands[3] };
  }
  if (opcode === "ssv") {
    return { class: first, instance: second, attribute: third, source: numberOrLiteral(operands[3]) };
  }
  return Object.fromEntries(
    operands.map((operand, index) => [`arg${index + 1}`, numberOrLiteral(operand)]),
  );
}

function splitOperands(text: string): string[] {
  const operands: string[] = [];
  let squareDepth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === "[") squareDepth++;
    else if (char === "]") squareDepth = Math.max(0, squareDepth - 1);
    else if (char === "," && squareDepth === 0) {
      operands.push(text.slice(start, index).trim());
      start = index + 1;
    }
  }
  operands.push(text.slice(start).trim());
  return operands.filter(Boolean);
}

function numberOrLiteral(value: string | undefined): unknown {
  if (value === undefined) return undefined;
  const numeric = Number(value);
  return Number.isFinite(numeric) && value.trim() !== "" ? numeric : value;
}

function findBalancedEnd(text: string, start: number, open: string, close: string): number {
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (char === open) depth++;
    else if (char === close) {
      depth--;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function stripTerminator(text: string): string {
  return text.trim().replace(/;$/, "");
}

function joinPath(parent: string, child: string): string {
  return parent ? `${parent}.${child}` : child;
}

function rungLine(number: string | undefined): number | undefined {
  const numeric = Number(number);
  return Number.isFinite(numeric) ? numeric + 1 : undefined;
}
