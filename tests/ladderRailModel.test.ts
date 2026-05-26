import { describe, expect, it } from "vitest";
import {
  createInstructionRoleResolver,
  getRungValidationErrors,
  isValidRailTree,
  parseRailSegments,
  type InstructionRoleResolver,
} from "../webviews/src/ladder-rail-model";

function isValid(text: string, resolveInstructionRole?: InstructionRoleResolver): boolean {
  return isValidRailTree(parseRailSegments(text.replace(/;$/, "")), resolveInstructionRole);
}

function errorsFor(text: string, resolveInstructionRole?: InstructionRoleResolver) {
  return getRungValidationErrors(parseRailSegments(text.replace(/;$/, "")), resolveInstructionRole);
}

describe("ladder rail instruction order validation", () => {
  it("allows action, condition, action ordering when the rail terminates in an action", () => {
    expect(isValid("MOV(Source,Dest)XIC(Check)OTE(Output);")).toBe(true);
  });

  it("allows condition, action, action ordering when the rail terminates in an action", () => {
    expect(isValid("XIC(Check)MOV(Source,Dest)OTE(Output);")).toBe(true);
  });

  it("allows output instructions between input instructions when the rung still terminates in an output", () => {
    expect(isValid("XIC(CheckA)MOV(Source,Dest)XIC(CheckB)OTE(Output);")).toBe(true);
  });

  it("rejects action, action, condition ordering when the rail terminates in a condition", () => {
    expect(isValid("MOV(Source,Dest)OTE(Output)XIC(Check);")).toBe(false);
  });

  it("treats AFI as an input/condition instruction for terminal validation", () => {
    expect(isValid("AFI();")).toBe(false);
    expect(isValid("AFI()OTE(Output);")).toBe(true);
  });

  it("rejects a terminal branch when any branch path terminates in a condition", () => {
    expect(isValid("[OTE(Output),XIC(Check)];")).toBe(false);
  });

  it("allows a condition branch followed by a terminal action", () => {
    expect(isValid("[XIC(CheckA),XIC(CheckB)]OTE(Output);")).toBe(true);
  });

  it("allows a terminal branch when every non-empty branch path terminates in an action", () => {
    expect(isValid("[OTE(OutputA),MOV(Source,Dest)];")).toBe(true);
  });

  it("rejects a nested terminal branch with any nested path ending in a condition", () => {
    expect(isValid("[OTE(OutputA),[OTE(OutputB),XIC(Check)]];")).toBe(false);
  });

  it("classifies Add-On Instructions with only input parameters as input instructions", () => {
    const resolveInstructionRole = createInstructionRoleResolver([
      {
        name: "INPUT_ONLY_AOI",
        parameters: [
          { name: "Cmd", usage: "Input" },
          { name: "EnableOut", usage: "Output" },
        ],
      },
      {
        name: "OUTPUT_AOI",
        parameters: [
          { name: "Cmd", usage: "Input" },
          { name: "Done", usage: "Output" },
        ],
      },
    ]);

    expect(isValid("XIC(Check)INPUT_ONLY_AOI(Instance,Cmd);", resolveInstructionRole)).toBe(false);
    expect(
      isValid("INPUT_ONLY_AOI(Instance,Cmd)OUTPUT_AOI(Instance,Cmd,Done);", resolveInstructionRole),
    ).toBe(true);
  });

  it("parses instruction operands that contain nested expression parentheses", () => {
    const [instruction] = parseRailSegments("CPT(Dest,(Source+1)*Scale)");
    expect(instruction).toEqual({
      kind: "instruction",
      mnemonic: "CPT",
      operands: ["Dest", "(Source+1)*Scale"],
    });
    expect(isValid("CPT(Dest,(Source+1)*Scale);")).toBe(true);
  });
});

describe("shorted branch detection", () => {
  it("reports shorted branch for an empty rung", () => {
    expect(errorsFor("")).toEqual([{ mnemonic: "", message: "shorted branch detected" }]);
  });

  it("reports shorted branch for a branch lane with no instructions", () => {
    expect(errorsFor("BST XIC(A) NXB BND")).toContainEqual({
      mnemonic: "",
      message: "shorted branch detected",
    });
  });

  it("reports shorted branch for nested empty branch lanes", () => {
    const errors = errorsFor("BST BST XIC(A) NXB BND NXB BND");
    const shortedErrors = errors.filter((e) => e.message === "shorted branch detected");
    expect(shortedErrors.length).toBe(2);
  });

  it("does not report shorted branch when all branch lanes have content", () => {
    expect(errorsFor("BST OTE(A) NXB OTE(B) BND")).toEqual([]);
  });

  it("reports shorted branch alongside terminal validation errors", () => {
    const errors = errorsFor("BST XIC(A) NXB BND XIC(Check)");
    expect(errors).toContainEqual({ mnemonic: "", message: "shorted branch detected" });
    expect(errors).toContainEqual({
      mnemonic: "XIC",
      message: "XIC must be followed by an action instruction",
    });
  });
});
