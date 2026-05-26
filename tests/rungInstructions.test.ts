import { describe, expect, it } from "vitest";
import { parseRungInstructions, parseRuntimeInstructionTree } from "../src/bridge/rungInstructions";

describe("rung instruction parser", () => {
  it("keeps multidimensional array tag operands intact", () => {
    const instructions = parseRungInstructions({
      routineId: "routine",
      rungId: "rung",
      rungNumber: "0",
      text: "[XIC(UL1_4_TPE1) OTE(Belts[1,1].PE) ,MOVE(UL1_5_FPM,Belts[1,1].Current_Speed) ];",
    });

    expect(instructions.map((instruction) => instruction.operands)).toEqual([
      ["UL1_4_TPE1"],
      ["Belts[1,1].PE"],
      ["UL1_5_FPM", "Belts[1,1].Current_Speed"],
    ]);
    expect(instructions[1]?.args).toEqual({ tag: "Belts[1,1].PE" });
    expect(instructions[2]?.args).toEqual({
      source: "UL1_5_FPM",
      dest: "Belts[1,1].Current_Speed",
    });
  });

  it("keeps expression indices inside tag operands intact", () => {
    const [instruction] = parseRuntimeInstructionTree({
      routineId: "routine",
      rungId: "rung",
      rungNumber: "0",
      text: "XIC(Belts[R20_Line,R20_Belt-1].Pulse);",
    });

    expect(instruction?.args).toEqual({ tag: "Belts[R20_Line,R20_Belt-1].Pulse" });
  });

  it("passes unknown mnemonics through to the runtime instead of converting to nop", () => {
    const instructions = parseRuntimeInstructionTree({
      routineId: "routine",
      rungId: "rung",
      rungNumber: "0",
      text: "EQ(A,B)AFI();",
    });

    expect(instructions.map((instruction) => instruction.opcode)).toEqual(["equ", "afi"]);
    expect(instructions[1]?.args).toEqual({});
  });

  it("maps control-flow and system instructions to runtime argument names", () => {
    const instructions = parseRuntimeInstructionTree({
      routineId: "routine",
      rungId: "rung",
      rungNumber: "0",
      text: "FOR(R060_Gapping,R60_Index,Populate_Index,2,-1)JMP(R40_Loop)LBL(R40_Loop)GSV(Task,MainTask,Rate,Task_Rate);",
    });

    expect(instructions.map((instruction) => instruction.args)).toEqual([
      {
        routine: "R060_Gapping",
        index: "R60_Index",
        initial: "Populate_Index",
        terminal: 2,
        step: -1,
      },
      { label: "R40_Loop" },
      { label: "R40_Loop" },
      { class: "Task", instance: "MainTask", attribute: "Rate", dest: "Task_Rate" },
    ]);
  });

  it("maps file and compute instruction destinations to runtime dest fields", () => {
    const instructions = parseRuntimeInstructionTree({
      routineId: "routine",
      rungId: "rung",
      rungNumber: "0",
      text: "COP(Empty_PKG,Packages[0],1)CPS(Packages[2],Packages[1],Populate_Index)FLL(0,Packages[0],50)CPT(Target,Source+1);",
    });

    expect(instructions.map((instruction) => instruction.args)).toEqual([
      { source: "Empty_PKG", dest: "Packages[0]", length: 1 },
      { source: "Packages[2]", dest: "Packages[1]", length: "Populate_Index" },
      { source: 0, dest: "Packages[0]", length: 50 },
      { dest: "Target", expression: "Source+1" },
    ]);
  });

  it("compiles known AOI calls to fb.call instructions", () => {
    const [instruction] = parseRuntimeInstructionTree({
      routineId: "routine",
      rungId: "rung",
      rungNumber: "0",
      text: "RND_Encoder(Enc,Task_Rate,Speed,30);",
      aoiDefinitions: {
        RND_ENCODER: {
          name: "RND_Encoder",
          parameters: [
            { name: "EnableIn", bindable: false },
            { name: "EnableOut", bindable: false },
            { name: "Task_Rate" },
            { name: "Current_Speed" },
            { name: "Degrees" },
            { name: "Pulse", bindable: false },
          ],
        },
      },
      literalTag: (literal) => `runtime_literal_${literal}`,
    });

    expect(instruction?.opcode).toBe("fb.call");
    expect(instruction?.args).toEqual({
      definition: "RND_Encoder",
      instance: "Enc",
      parameters: {
        Task_Rate: "Task_Rate",
        Current_Speed: "Speed",
        Degrees: "runtime_literal_30",
      },
    });
  });
});
