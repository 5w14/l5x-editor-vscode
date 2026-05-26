import afiSvg from "../assets/instructions/AFI.svg?raw";
import nopSvg from "../assets/instructions/NOP.svg?raw";
import onsSvg from "../assets/instructions/ONS.svg?raw";
import oteSvg from "../assets/instructions/OTE.svg?raw";
import otlSvg from "../assets/instructions/OTL.svg?raw";
import otuSvg from "../assets/instructions/OTU.svg?raw";
import xicSvg from "../assets/instructions/XIC.svg?raw";
import xioSvg from "../assets/instructions/XIO.svg?raw";

export type InstructionIconKind = "contact" | "coil" | "inline";

export interface InstructionIconDefinition {
  kind: InstructionIconKind;
  mnemonic: string;
  svg: string;
}

const instructionIconRegistry = {
  AFI: { kind: "contact", mnemonic: "AFI", svg: afiSvg },
  NOP: { kind: "inline", mnemonic: "NOP", svg: nopSvg },
  ONS: { kind: "contact", mnemonic: "ONS", svg: onsSvg },
  OTE: { kind: "coil", mnemonic: "OTE", svg: oteSvg },
  OTL: { kind: "coil", mnemonic: "OTL", svg: otlSvg },
  OTU: { kind: "coil", mnemonic: "OTU", svg: otuSvg },
  XIC: { kind: "contact", mnemonic: "XIC", svg: xicSvg },
  XIO: { kind: "contact", mnemonic: "XIO", svg: xioSvg },
} as const satisfies Record<string, InstructionIconDefinition>;

type InstructionIconMnemonic = keyof typeof instructionIconRegistry;

const instructionIconMnemonics = Object.keys(instructionIconRegistry) as InstructionIconMnemonic[];

function isInstructionIconMnemonic(mnemonic: string): mnemonic is InstructionIconMnemonic {
  return mnemonic in instructionIconRegistry;
}

export const iconInstructionMnemonics: string[] = instructionIconMnemonics;

export const contactInstructionMnemonics: string[] = instructionIconMnemonics.filter(
  (mnemonic) => instructionIconRegistry[mnemonic]?.kind === "contact",
);

export const coilInstructionMnemonics: string[] = instructionIconMnemonics.filter(
  (mnemonic) => instructionIconRegistry[mnemonic]?.kind === "coil",
);

export const outputInstructionMnemonics = coilInstructionMnemonics;

export function getInstructionIcon(mnemonic: string): InstructionIconDefinition | undefined {
  const normalizedMnemonic = mnemonic.toUpperCase();
  if (!isInstructionIconMnemonic(normalizedMnemonic)) {
    return undefined;
  }
  return instructionIconRegistry[normalizedMnemonic];
}

export function hasInstructionIcon(mnemonic: string): boolean {
  return Boolean(getInstructionIcon(mnemonic));
}
