import { describe, expect, it } from "vitest";
import {
  addAoiDefinition,
  addDataTypeDefinition,
  addModuleDefinition,
  addProgramDefinition,
  addTaskDefinition,
  exportL5x,
  parseL5x,
  stableId,
  updateLadderRungText,
  updateStructuredTextRoutine,
} from "../src/documents/l5xSerializer";

const sample = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<RSLogix5000Content SchemaRevision="1.0" SoftwareRevision="33.00" TargetName="Demo" TargetType="Controller">
  <Controller Name="Demo" ProcessorType="1756-L85E" MajorRev="33">
    <Tags>
      <Tag Name="Start" DataType="BOOL" />
    </Tags>
    <Programs>
      <Program Name="MainProgram" MainRoutineName="MainRoutine">
        <Routines>
          <Routine Name="MainRoutine" Type="RLL">
            <RLLContent>
              <Rung Number="0" Type="N">
                <Text><![CDATA[XIC(Start)OTE(Motor);]]></Text>
              </Rung>
            </RLLContent>
          </Routine>
        </Routines>
      </Program>
    </Programs>
    <UnknownRockwellNode Name="PreserveMe" />
  </Controller>
</RSLogix5000Content>`;

describe("l5x serializer", () => {
  it("parses indexed controller, routines, tags, and unsupported XML", () => {
    const document = parseL5x(sample, "Demo.l5x");
    expect(document.controller.name).toBe("Demo");
    expect(document.tags.controller[0]?.name).toBe("Start");
    expect(document.routines.all[0]?.rungs[0]?.text).toContain("XIC(Start)");
    expect(document.unsupportedTopLevel).toContain("UnknownRockwellNode");
  });

  it("exports unknown XML after rung mutation", () => {
    const document = parseL5x(sample, "Demo.l5x");
    const routine = document.routines.all[0]!;
    const rung = routine.rungs[0]!;
    updateLadderRungText(document, routine.id, rung.id, "XIC(Start)OTL(Motor);");
    const exported = exportL5x(document);
    expect(exported).toContain("UnknownRockwellNode");
    expect(exported).toContain("OTL(Motor)");
  });

  it("reads Studio 5000 multiline CDATA rung text", () => {
    const document = parseL5x(
      `<RSLogix5000Content><Controller Name="Demo"><Programs><Program Name="MainProgram"><Routines><Routine Name="MainRoutine" Type="RLL"><RLLContent><Rung Number="0" Type="N"><Text>
<![CDATA[MOVE(0.2,FPM_TO_IPS)MOVE(1,Speed_Multiplier);]]>
</Text></Rung></RLLContent></Routine></Routines></Program></Programs></Controller></RSLogix5000Content>`,
      "StudioExport.L5X",
    );

    expect(document.routines.all[0]?.rungs[0]?.text).toBe(
      "MOVE(0.2,FPM_TO_IPS)MOVE(1,Speed_Multiplier);",
    );
  });

  it("parses AOI parameters, local tags, and ladder logic", () => {
    const document = parseL5x(
      `<RSLogix5000Content><Controller Name="Demo"><AddOnInstructionDefinitions><AddOnInstructionDefinition Name="RND_Encoder" Revision="1.0"><Parameters><Parameter Name="Task_Rate" TagType="Base" DataType="DINT" Usage="Input" Required="true" Visible="true"/></Parameters><LocalTags><LocalTag Name="FPM_TO_IPS" DataType="REAL" Radix="Float"/></LocalTags><Routines><Routine Name="Logic" Type="RLL"><RLLContent><Rung Number="0" Type="N"><Text><![CDATA[MOVE(0.2,FPM_TO_IPS)MOVE(1,Speed_Multiplier);]]></Text></Rung></RLLContent></Routine></Routines></AddOnInstructionDefinition></AddOnInstructionDefinitions></Controller></RSLogix5000Content>`,
      "Aoi.L5X",
    );

    const aoi = document.aois.all[0];
    expect(aoi?.name).toBe("RND_Encoder");
    expect(aoi?.parameters[0]?.name).toBe("Task_Rate");
    expect(aoi?.localTags[0]?.name).toBe("FPM_TO_IPS");
    expect(aoi?.routines[0]?.rungs[0]?.text).toBe("MOVE(0.2,FPM_TO_IPS)MOVE(1,Speed_Multiplier);");
  });

  it("parses scheduled programs, modules, tag metadata, and ST routines", () => {
    const document = parseL5x(
      `<RSLogix5000Content><Controller Name="Demo"><Modules><Module Name="Local" CatalogNumber="1756-L73" Major="36" Minor="11"><Ports><Port Id="1" Address="9" Type="ICP" Upstream="false"/></Ports></Module></Modules><Tasks><Task Name="MainTask" Type="PERIODIC"><ScheduledPrograms><ScheduledProgram Name="MainProgram"/></ScheduledPrograms></Task></Tasks><Tags><Tag Name="Speed" TagType="Base" DataType="DINT" Radix="Decimal" ExternalAccess="Read/Write"><Data Format="L5K"><![CDATA[280]]></Data></Tag></Tags><Programs><Program Name="MainProgram"><Routines><Routine Name="Reset" Type="ST"><STContent><Line Number="0"><![CDATA[FOR j := 1 TO 9 DO]]></Line><Line Number="1"><![CDATA[END_FOR;]]></Line></STContent></Routine></Routines></Program></Programs></Controller></RSLogix5000Content>`,
      "GapperBits.L5X",
    );

    expect(document.tasks[0]?.programs).toEqual(["MainProgram"]);
    expect(document.modules[0]?.catalogNumber).toBe("1756-L73");
    expect(document.tags.controller[0]?.radix).toBe("Decimal");
    expect(document.tags.controller[0]?.value).toBe("280");
    expect(document.routines.all[0]?.stLines.map((line) => line.text)).toEqual([
      "FOR j := 1 TO 9 DO",
      "END_FOR;",
    ]);
  });

  it("updates Structured Text routines for VS Code text edits", () => {
    const document = parseL5x(
      `<RSLogix5000Content><Controller Name="Demo"><Programs><Program Name="MainProgram"><Routines><Routine Name="Reset" Type="ST"><STContent><Line Number="0"><![CDATA[FOR j := 1 TO 9 DO]]></Line><Line Number="1"><![CDATA[END_FOR;]]></Line></STContent></Routine></Routines></Program></Programs></Controller></RSLogix5000Content>`,
      "StructuredText.L5X",
    );
    const routine = document.routines.all[0]!;

    updateStructuredTextRoutine(document, routine.id, "IF Counter < Limit THEN\nEND_IF;");

    expect(document.routines.all[0]?.stLines.map((line) => line.text)).toEqual([
      "IF Counter < Limit THEN",
      "END_IF;",
    ]);
    const exported = exportL5x(document);
    expect(exported).toContain("<![CDATA[IF Counter < Limit THEN]]>");
    expect(exported).not.toContain("IF Counter &lt; Limit THEN");
    expect(exported).not.toContain("FOR j := 1 TO 9 DO");
  });

  it("adds task, program, AOI, data type, and module definitions to model and XML", () => {
    const document = parseL5x(
      `<RSLogix5000Content><Controller Name="Demo"></Controller></RSLogix5000Content>`,
      "Create.L5X",
    );

    addTaskDefinition(document, {
      name: "FastTask",
      type: "PERIODIC",
      rate: "10",
      priority: "10",
      watchdog: "500",
      inhibited: "false",
    });
    addProgramDefinition(document, { name: "MainProgram", mainRoutineName: "Main" }, "FastTask");
    addAoiDefinition(document, { name: "MyAoi", revision: "1.0" });
    addDataTypeDefinition(document, { name: "MyType", family: "NoFamily", class: "User" });
    addModuleDefinition(document, {
      name: "Local",
      catalogNumber: "Generic",
      major: "1",
      minor: "1",
      inhibited: "false",
    });

    expect(document.tasks[0]?.programs).toEqual(["MainProgram"]);
    expect(document.programs[0]?.mainRoutineName).toBe("Main");
    expect(document.aois.byName.MyAoi?.revision).toBe("1.0");
    expect(document.dataTypes.byName.MyType?.class).toBe("User");
    expect(document.modules[0]?.catalogNumber).toBe("Generic");
    const exported = exportL5x(document);
    expect(exported).toContain("<Tasks>");
    expect(exported).toContain("<ScheduledProgram Name=\"MainProgram\"");
    expect(exported).toContain("<Program Name=\"MainProgram\" MainRoutineName=\"Main\"");
    expect(exported).toContain("<AddOnInstructionDefinition Name=\"MyAoi\" Revision=\"1.0\"");
    expect(exported).toContain("<DataType Name=\"MyType\" Family=\"NoFamily\" Class=\"User\"");
    expect(exported).toContain("<Module Name=\"Local\" CatalogNumber=\"Generic\"");
  });

  it("creates deterministic IDs", () => {
    expect(stableId("Document", "Demo.l5x", "Main Routine")).toBe(stableId("Document", "Demo.l5x", "Main Routine"));
    expect(stableId("Routine", "Main Program", "Main Routine")).toBe("routine-main-program-main-routine");
  });
});
