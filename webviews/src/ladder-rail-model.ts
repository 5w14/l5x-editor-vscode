import type { BranchSegment, RailSegment } from "./instruction-renderers/types";

export type SegmentFlowRole = "condition" | "action" | "neutral";
export type InstructionRoleResolver = (mnemonic: string) => SegmentFlowRole | undefined;

export interface InstructionRoleDefinition {
  name: string;
  parameters?: Array<{ name: string; usage?: string }>;
}

const actionMnemonics = new Set([
  "OTE",
  "OTL",
  "OTU",
  "TON",
  "TOF",
  "RTO",
  "TP",
  "CTU",
  "CTD",
  "CTUD",
  "RES",
  "OSR",
  "OSF",
  "MOV",
  "MOVE",
  "MVM",
  "COP",
  "FLL",
  "FAL",
  "BTD",
  "CLR",
  "AND",
  "OR",
  "XOR",
  "NOT",
  "ADD",
  "SUB",
  "MUL",
  "DIV",
  "MOD",
  "NEG",
  "ABS",
  "SQR",
  "CPT",
  "JSR",
  "SBR",
  "RET",
  "JMP",
  "LBL",
  "MCR",
  "TND",
  "FOR",
  "BRK",
  "PID",
  "MSG",
  "GSV",
  "SSV",
  "BTR",
  "BTW",
  "SCP",
  "DTR",
  "NOP",
]);

const conditionMnemonics = new Set([
  "AFI",
  "CMP",
  "XIC",
  "XIO",
  "ONS",
  "EQU",
  "EQ",
  "NE",
  "NEQ",
  "GT",
  "GRT",
  "GE",
  "GEQ",
  "LT",
  "LES",
  "LE",
  "LEQ",
  "LIM",
  "LIMIT",
  "MEQ",
]);

export function createInstructionRoleResolver(
  definitions: InstructionRoleDefinition[] | undefined,
): InstructionRoleResolver {
  const roles = new Map(
    (definitions ?? []).map((definition) => [
      definition.name.toUpperCase(),
      instructionRoleForDefinition(definition),
    ]),
  );

  return (mnemonic) => roles.get(mnemonic.toUpperCase());
}

export function isValidRailTree(
  segments: RailSegment[],
  resolveInstructionRole?: InstructionRoleResolver,
): boolean {
  const roles = railTerminalRoles(segments, resolveInstructionRole);
  return roles.length > 0 && roles.every((role) => role === "action");
}

export interface RungValidationError {
  mnemonic: string;
  message: string;
}

export function getRungValidationErrors(
  segments: RailSegment[],
  resolveInstructionRole?: InstructionRoleResolver,
): RungValidationError[] {
  const errors: RungValidationError[] = [];

  function checkShorted(segs: RailSegment[]): void {
    if (segs.length === 0 || !segs.some(segmentHasContent)) {
      errors.push({ mnemonic: "", message: "shorted branch detected" });
      return;
    }
    for (const segment of segs) {
      if (segment.kind === "branch") {
        for (const lane of segment.lanes) {
          checkShorted(lane);
        }
      }
    }
  }

  function checkTerminal(segs: RailSegment[]): void {
    let lastContentSegment: RailSegment | undefined;
    for (const segment of segs) {
      if (segmentHasContent(segment)) {
        lastContentSegment = segment;
      }
    }

    if (!lastContentSegment) return;

    if (lastContentSegment.kind === "instruction") {
      const role = instructionFlowRole(lastContentSegment.mnemonic, resolveInstructionRole);
      if (role !== "action") {
        errors.push({
          mnemonic: lastContentSegment.mnemonic,
          message: `${lastContentSegment.mnemonic} must be followed by an action instruction`,
        });
      }
    } else if (lastContentSegment.kind === "branch") {
      for (const lane of lastContentSegment.lanes) {
        checkTerminal(lane);
      }
    }
  }

  checkShorted(segments);
  checkTerminal(segments);
  return errors;
}

export function rightAlignedSegmentStartIndex(
  segments: RailSegment[],
  resolveInstructionRole?: InstructionRoleResolver,
): number {
  let startIndex = -1;
  for (let index = segments.length - 1; index >= 0; index--) {
    if (!isPureActionPlacementSegment(segments[index], resolveInstructionRole)) break;
    startIndex = index;
  }
  return startIndex;
}

export function segmentPlacementRole(
  segment: RailSegment,
  index: number,
  rightAlignedStartIndex: number,
): SegmentFlowRole {
  if (rightAlignedStartIndex >= 0 && index >= rightAlignedStartIndex) return "action";
  return segmentHasContent(segment) ? "condition" : "neutral";
}

export function parseRailSegments(text: string): RailSegment[] {
  const segments: RailSegment[] = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (/\s/.test(char ?? "")) {
      index++;
      continue;
    }

    if (isWordAt(text, index, "BST")) {
      const parsed = parseBstBranch(text, index);
      if (parsed) {
        segments.push(parsed.segment);
        index = parsed.end;
        continue;
      }
    }

    if (char === "[") {
      const end = findBalancedEnd(text, index, "[", "]");
      if (end > index) {
        segments.push({
          kind: "branch",
          lanes: splitTopLevel(text.slice(index + 1, end), ",").map(parseRailSegments),
        });
        index = end + 1;
        continue;
      }
    }

    const parsedInstruction = parseInstruction(text, index);
    if (parsedInstruction) {
      segments.push(parsedInstruction.segment);
      index = parsedInstruction.end;
      continue;
    }

    index++;
  }
  return segments;
}

function instructionRoleForDefinition(definition: InstructionRoleDefinition): SegmentFlowRole {
  const hasOutputLikeParameter = (definition.parameters ?? []).some((parameter) => {
    if (parameter.name.toUpperCase() === "ENABLEOUT") return false;
    const usage = (parameter.usage ?? "").toUpperCase();
    return usage === "OUTPUT" || usage === "INOUT";
  });

  return hasOutputLikeParameter ? "action" : "condition";
}

function isPureActionPlacementSegment(
  segment: RailSegment | undefined,
  resolveInstructionRole?: InstructionRoleResolver,
): boolean {
  if (!segment) return false;
  if (segment.kind === "instruction")
    return instructionFlowRole(segment.mnemonic, resolveInstructionRole) === "action";

  const laneRoles = segment.lanes.map((lane) => railPlacementRole(lane, resolveInstructionRole));
  const nonEmptyLaneRoles = laneRoles.filter((role) => role !== "neutral");
  return nonEmptyLaneRoles.length > 0 && nonEmptyLaneRoles.every((role) => role === "action");
}

function railTerminalRoles(
  segments: RailSegment[],
  resolveInstructionRole?: InstructionRoleResolver,
): SegmentFlowRole[] {
  let roles: SegmentFlowRole[] = [];
  for (const segment of segments) {
    const segmentRoles = segmentTerminalRoles(segment, resolveInstructionRole);
    if (segmentRoles.length > 0) roles = segmentRoles;
  }
  return roles;
}

function segmentTerminalRoles(
  segment: RailSegment | undefined,
  resolveInstructionRole?: InstructionRoleResolver,
): SegmentFlowRole[] {
  if (!segment) return [];
  if (segment.kind === "instruction")
    return [instructionFlowRole(segment.mnemonic, resolveInstructionRole)];

  return segment.lanes.flatMap((lane) => railTerminalRoles(lane, resolveInstructionRole));
}

function railPlacementRole(
  segments: RailSegment[],
  resolveInstructionRole?: InstructionRoleResolver,
): SegmentFlowRole {
  if (segments.length === 0) return "neutral";
  return segments.every((segment) => isPureActionPlacementSegment(segment, resolveInstructionRole))
    ? "action"
    : "condition";
}

function instructionFlowRole(
  mnemonic: string,
  resolveInstructionRole?: InstructionRoleResolver,
): SegmentFlowRole {
  const normalized = mnemonic.toUpperCase();
  const resolved = resolveInstructionRole?.(normalized);
  if (resolved) return resolved;
  if (conditionMnemonics.has(normalized)) return "condition";
  if (actionMnemonics.has(normalized)) return "action";
  return "action";
}

function segmentHasContent(segment: RailSegment): boolean {
  return segment.kind === "instruction" || branchHasContent(segment);
}

function branchHasContent(branch: BranchSegment): boolean {
  return branch.lanes.some((lane) => lane.some(segmentHasContent));
}

function parseInstruction(
  text: string,
  start: number,
): { segment: Extract<RailSegment, { kind: "instruction" }>; end: number } | undefined {
  const match = /^([A-Z][A-Z0-9_]*)\s*\(/i.exec(text.slice(start));
  if (!match) return undefined;

  const mnemonic = match[1]?.toUpperCase() ?? "UNKNOWN";
  const open = start + match[0].lastIndexOf("(");
  const close = findBalancedEnd(text, open, "(", ")");
  if (close <= open) return undefined;

  return {
    segment: {
      kind: "instruction",
      mnemonic,
      operands: splitOperands(text.slice(open + 1, close)),
    },
    end: close + 1,
  };
}

function parseBstBranch(
  text: string,
  start: number,
): { segment: BranchSegment; end: number } | undefined {
  let index = start + 3;
  const lanes: RailSegment[][] = [];
  let laneStart = index;
  let depth = 1;
  while (index < text.length) {
    if (isWordAt(text, index, "BST")) {
      depth++;
      index += 3;
      continue;
    }
    if (isWordAt(text, index, "BND")) {
      depth--;
      if (depth === 0) {
        lanes.push(parseRailSegments(text.slice(laneStart, index)));
        return { segment: { kind: "branch", lanes }, end: index + 3 };
      }
      index += 3;
      continue;
    }
    if (depth === 1 && isWordAt(text, index, "NXB")) {
      lanes.push(parseRailSegments(text.slice(laneStart, index)));
      index += 3;
      laneStart = index;
      continue;
    }
    index++;
  }
  return undefined;
}

function splitOperands(text: string): string[] {
  return splitTopLevel(text, ",")
    .map((operand) => operand.trim())
    .filter(Boolean);
}

function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let squareDepth = 0;
  let parenDepth = 0;
  let start = 0;

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === "[") squareDepth++;
    else if (char === "]") squareDepth = Math.max(0, squareDepth - 1);
    else if (char === "(") parenDepth++;
    else if (char === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (char === separator && squareDepth === 0 && parenDepth === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }

  parts.push(text.slice(start));
  return parts;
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

function isWordAt(text: string, index: number, word: string): boolean {
  if (text.slice(index, index + word.length).toUpperCase() !== word) return false;
  const before = text[index - 1];
  const after = text[index + word.length];
  return !/[A-Za-z0-9_]/.test(before ?? "") && !/[A-Za-z0-9_]/.test(after ?? "");
}
