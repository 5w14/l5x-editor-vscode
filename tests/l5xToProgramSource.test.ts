import { describe, expect, it, vi } from "vitest";
import { compileL5xToProgramSource } from "../src/bridge/l5xToProgramSource";
import { parseL5x, stableId } from "../src/documents/l5xSerializer";

vi.mock("vscode", () => ({
  Diagnostic: class {
    constructor(
      readonly range: unknown,
      readonly message: string,
      readonly severity: unknown,
    ) {}
  },
  DiagnosticSeverity: { Warning: 1 },
  Range: class {
    constructor(
      readonly startLine: number,
      readonly startCharacter: number,
      readonly endLine: number,
      readonly endCharacter: number,
    ) {}
  },
}));

describe("l5x runtime bridge", () => {
  it("scans only the main routine while keeping helper routines callable", async () => {
    const document = parseL5x(
      `<RSLogix5000Content><Controller Name="Demo"><Programs><Program Name="MainProgram" MainRoutineName="MainRoutine"><Routines><Routine Name="HelperBefore" Type="RLL"><RLLContent><Rung Number="0" Type="N"><Text><![CDATA[OTE(HelperBeforeRan);]]></Text></Rung></RLLContent></Routine><Routine Name="MainRoutine" Type="RLL"><RLLContent><Rung Number="0" Type="N"><Text><![CDATA[JSR(HelperAfter)OTE(MainRan);]]></Text></Rung></RLLContent></Routine><Routine Name="HelperAfter" Type="RLL"><RLLContent><Rung Number="0" Type="N"><Text><![CDATA[OTE(HelperAfterRan);]]></Text></Rung></RLLContent></Routine></Routines></Program></Programs></Controller></RSLogix5000Content>`,
      "MainOnly.L5X",
    );

    const result = await compileL5xToProgramSource(document, { isCancellationRequested: false });

    expect(result.source.programs?.[0]?.routines?.map((routine) => routine.name)).toEqual([
      "MainRoutine",
    ]);
    expect(result.source.pous?.[0]?.body.routines?.map((routine) => routine.name)).toEqual([
      "HelperBefore",
      "HelperAfter",
    ]);
    const helperAfterId = stableId(
      "runtime-routine",
      stableId("routine", "program", "MainProgram", "HelperAfter"),
    );
    expect(result.source.programs?.[0]?.routines?.[0]?.rungs?.[0]?.instructions[0]).toMatchObject({
      opcode: "jsr",
      args: { routine: helperAfterId },
    });
  });

  it("builds runtime task configuration from scheduled L5X programs", async () => {
    const document = parseL5x(
      `<RSLogix5000Content><Controller Name="Demo"><Tasks><Task Name="FastTask" Type="PERIODIC" Rate="10" Priority="2" Watchdog="500" Inhibited="false"><ScheduledPrograms><ScheduledProgram Name="SecondProgram"/><ScheduledProgram Name="FirstProgram"/></ScheduledPrograms></Task></Tasks><Programs><Program Name="FirstProgram" MainRoutineName="Main"><Routines><Routine Name="Main" Type="RLL"><RLLContent><Rung Number="0" Type="N"><Text><![CDATA[NOP();]]></Text></Rung></RLLContent></Routine></Routines></Program><Program Name="SecondProgram" MainRoutineName="Main"><Routines><Routine Name="Main" Type="RLL"><RLLContent><Rung Number="0" Type="N"><Text><![CDATA[NOP();]]></Text></Rung></RLLContent></Routine></Routines></Program></Programs></Controller></RSLogix5000Content>`,
      "Tasks.L5X",
    );

    const result = await compileL5xToProgramSource(document, { isCancellationRequested: false });
    const resource = result.source.configuration?.resources[0];

    expect(resource?.tasks[0]).toMatchObject({
      name: "FastTask",
      kind: "periodic",
      priority: 2,
      periodMs: 10,
      watchdogMs: 500,
      inhibited: false,
    });
    expect(resource?.programs.map((program) => program.name)).toEqual([
      "SecondProgram",
      "FirstProgram",
    ]);
  });

  it("uses an AOI main routine when one is declared and keeps helpers callable", async () => {
    const document = parseL5x(
      `<RSLogix5000Content><Controller Name="Demo"><AddOnInstructionDefinitions><AddOnInstructionDefinition Name="Valve" Revision="1.0" MainRoutineName="Logic"><Parameters><Parameter Name="In" DataType="BOOL" Usage="Input" Visible="true"/></Parameters><Routines><Routine Name="Helper" Type="RLL"><RLLContent><Rung Number="0" Type="N"><Text><![CDATA[OTE(Local);]]></Text></Rung></RLLContent></Routine><Routine Name="Logic" Type="RLL"><RLLContent><Rung Number="0" Type="N"><Text><![CDATA[JSR(Helper);]]></Text></Rung></RLLContent></Routine></Routines></AddOnInstructionDefinition></AddOnInstructionDefinitions></Controller></RSLogix5000Content>`,
      "AoiMain.L5X",
    );

    const result = await compileL5xToProgramSource(document, { isCancellationRequested: false });

    expect(result.source.aois?.[0]?.routines.map((routine) => routine.name)).toEqual(["Logic"]);
    expect(
      result.source.pous
        ?.find((pou) => pou.metadata?.aoiName === "Valve")
        ?.body.routines?.map((routine) => routine.name),
    ).toEqual(["Helper"]);
  });
});
