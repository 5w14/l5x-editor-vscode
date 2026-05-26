import { describe, expect, it } from "vitest";
import {
  aoiOperandLabels,
  aoiOperandMetadata,
  aoiOutputOperandMetadata,
  aoiToCatalogItem,
  groupByCategory,
  instructionCatalog,
  instructionItemFromSource,
  searchInstructionCatalog,
  sortInstructionCategoriesForQuery,
} from "../webviews/src/instruction-catalog";

describe("instruction catalog search", () => {
  it("keeps the best matching category first while searching", () => {
    const results = searchInstructionCatalog("add");
    const categories = Object.keys(groupByCategory(results));

    expect(results[0]?.mnemonic).toBe("ADD");
    expect(sortInstructionCategoriesForQuery(categories, results, "add")[0]).toBe("Compute/Math");
  });

  it("uses catalog category order when there is no query", () => {
    expect(
      sortInstructionCategoriesForQuery(["Compute/Math", "Bit"], searchInstructionCatalog(""), ""),
    ).toEqual(["Bit", "Compute/Math"]);
  });

  it("creates an instruction item from pasted source with a terminator", () => {
    const item = instructionItemFromSource("MOV(1,3,2412,4);");
    expect(item?.mnemonic).toBe("MOV");
    expect(item?.operands).toEqual(["1", "3", "2412", "4"]);
    expect(item?.kind).toBe("box");
  });

  it("creates an instruction item from pasted source without a terminator", () => {
    const item = instructionItemFromSource("xio(My_Tag)");
    expect(item?.mnemonic).toBe("XIO");
    expect(item?.operands).toEqual(["My_Tag"]);
    expect(item?.kind).toBe("inline");
  });

  it("registers AFI as a built-in no-argument instruction", () => {
    const item = instructionItemFromSource("AFI();");
    expect(item?.mnemonic).toBe("AFI");
    expect(item?.operands).toEqual([]);
    expect(item?.kind).toBe("inline");
  });

  it("finds instructions by practical PLC terminology", () => {
    expect(searchInstructionCatalog("one shot")[0]?.mnemonic).toBe("ONS");
    expect(searchInstructionCatalog("rising edge")[0]?.mnemonic).toBe("ONS");
    expect(searchInstructionCatalog("disable")[0]?.mnemonic).toBe("AFI");
    expect(searchInstructionCatalog("normally closed")[0]?.mnemonic).toBe("XIO");
    expect(searchInstructionCatalog("coil")[0]?.mnemonic).toBe("OTE");
    expect(searchInstructionCatalog("range check")[0]?.mnemonic).toBe("LIMIT");
  });

  it("uses instruction descriptions instead of source labels", () => {
    expect(
      instructionCatalog.every(
        (item) => !/Studio 5000|CompactLogix|ControlLogix|GuardLogix/i.test(item.description),
      ),
    ).toBe(true);
    expect(instructionCatalog.every((item) => item.description.length <= 150)).toBe(true);
    expect(instructionCatalog.find((item) => item.mnemonic === "AFI")?.description).toBe(
      "Forces rung-condition-out false, commonly used to temporarily disable logic.",
    );
  });

  it("keeps AOI output parameters separate from call operands", () => {
    const aoi = {
      id: "aoi-1",
      name: "AOI_MCM",
      parameters: [
        { id: "p1", name: "Cmd", dataType: "BOOL", usage: "Input", visible: "true" },
        { id: "p2", name: "Done", dataType: "BOOL", usage: "Output", visible: "true" },
        { id: "p3", name: "EnableOut", dataType: "BOOL", usage: "Output", visible: "true" },
      ],
      localTags: [],
      routines: [],
    };

    expect(aoiOperandLabels(aoi)).toEqual(["AOI_MCM", "Cmd"]);
    expect(aoiOperandMetadata(aoi).map((operand) => operand.usage)).toEqual(["inout", "input"]);
    expect(aoiOutputOperandMetadata(aoi).map((operand) => operand.label)).toEqual(["Done"]);
    expect(aoiToCatalogItem(aoi).operands).toEqual(["Instance", "Cmd"]);
  });
});
