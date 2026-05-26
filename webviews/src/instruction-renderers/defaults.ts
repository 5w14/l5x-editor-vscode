import {
  registerInstructionRenderer,
  setFallbackInstructionRenderer,
  registerOperandLabels,
  BoxRenderer,
  InlineIconRenderer,
} from "./index";
import { instructionCatalog } from "../instruction-catalog";
import { iconInstructionMnemonics } from "./instruction-icons";

/** Register the built-in instruction renderers. Call once at app startup. */
export function registerDefaultInstructionRenderers(): void {
  registerInstructionRenderer(iconInstructionMnemonics, InlineIconRenderer);
  registerInstructionRenderer(
    [
      "TON",
      "TOF",
      "RTO",
      "TP",
      "CTU",
      "CTD",
      "CTUD",
      "RES",
      "MOV",
      "MOVE",
      "ADD",
      "SUB",
      "MUL",
      "DIV",
      "MOD",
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
      "JSR",
      "SBR",
      "RET",
    ],
    BoxRenderer,
  );
  setFallbackInstructionRenderer(BoxRenderer);

  for (const item of instructionCatalog) {
    if (item.operands.length > 0) {
      registerOperandLabels(item.mnemonic, item.operands);
    }
  }

  /* Default operand labels for built-in instructions */
  registerOperandLabels("MOV", ["Source", "Dest"]);
  registerOperandLabels("MOVE", ["Source", "Dest"]);
  registerOperandLabels("TON", ["Timer", "Preset", "Accum"]);
  registerOperandLabels("TOF", ["Timer", "Preset", "Accum"]);
  registerOperandLabels("RTO", ["Timer", "Preset", "Accum"]);
  registerOperandLabels("TP", ["Timer", "Preset", "Accum"]);
  registerOperandLabels("CTU", ["Counter", "Preset", "Accum"]);
  registerOperandLabels("CTD", ["Counter", "Preset", "Accum"]);
  registerOperandLabels("CTUD", ["Counter", "Preset", "Accum"]);
  registerOperandLabels("JSR", ["Routine"]);
  for (const mnemonic of [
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
  ]) {
    registerOperandLabels(mnemonic, ["Source A", "Source B"]);
  }
  registerOperandLabels("LIM", ["Low Limit", "Test", "High Limit"]);
  registerOperandLabels("LIMIT", ["Low Limit", "Test", "High Limit"]);
}
