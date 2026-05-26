import * as React from "react";
import type { InstructionRenderer, InstructionRendererContext } from "./types";

const rendererRegistry = new Map<string, InstructionRenderer>();
let fallbackRenderer: InstructionRenderer | null = null;

const operandLabelRegistry = new Map<string, string[]>();
export type OperandUsage = "input" | "output" | "inout";

export interface OperandMetadata {
  label: string;
  usage?: OperandUsage;
}

const operandMetadataRegistry = new Map<string, OperandMetadata[]>();
const outputOperandMetadataRegistry = new Map<string, OperandMetadata[]>();

/**
 * Register a React component to render a specific instruction mnemonic.
 * Pass an array of mnemonics to register the same renderer for multiple instructions.
 *
 * Example:
 *   registerInstructionRenderer("XIC", ContactRenderer);
 *   registerInstructionRenderer(["XIC", "XIO"], ContactRenderer);
 */
export function registerInstructionRenderer(
  mnemonic: string | string[],
  renderer: InstructionRenderer,
): void {
  const mnemonics = Array.isArray(mnemonic) ? mnemonic : [mnemonic];
  for (const m of mnemonics) {
    rendererRegistry.set(m.toUpperCase(), renderer);
  }
}

/** Set the fallback renderer used when no specific renderer is registered. */
export function setFallbackInstructionRenderer(renderer: InstructionRenderer): void {
  fallbackRenderer = renderer;
}

/** Get the renderer for a mnemonic, falling back to the fallback renderer. */
export function getInstructionRenderer(mnemonic: string): InstructionRenderer {
  return rendererRegistry.get(mnemonic.toUpperCase()) ?? fallbackRenderer ?? (() => null);
}

/** Check whether a renderer has been registered for a mnemonic. */
export function hasInstructionRenderer(mnemonic: string): boolean {
  return rendererRegistry.has(mnemonic.toUpperCase());
}

/** Remove a registered renderer for one or more mnemonics. */
export function unregisterInstructionRenderer(mnemonic: string | string[]): void {
  const mnemonics = Array.isArray(mnemonic) ? mnemonic : [mnemonic];
  for (const m of mnemonics) {
    rendererRegistry.delete(m.toUpperCase());
  }
}

/** Return a list of all registered mnemonics. Useful for debugging or UI listings. */
export function getRegisteredMnemonics(): string[] {
  return Array.from(rendererRegistry.keys());
}

/**
 * Register human-readable operand labels for a mnemonic so the built-in
 * BoxRenderer can display them instead of generic "Arg N" labels.
 *
 * Example:
 *   registerOperandLabels("PID", ["PV", "SP", "CV", "Auto"]);
 *   registerOperandLabels("MY_BLOCK", ["Input", "Output", "Config"]);
 */
export function registerOperandLabels(mnemonic: string, labels: string[]): void {
  operandLabelRegistry.set(mnemonic.toUpperCase(), labels);
  operandMetadataRegistry.set(
    mnemonic.toUpperCase(),
    labels.map((label) => ({ label })),
  );
  outputOperandMetadataRegistry.delete(mnemonic.toUpperCase());
}

export function registerOperandMetadata(
  mnemonic: string,
  operands: OperandMetadata[],
  outputs: OperandMetadata[] = [],
): void {
  operandMetadataRegistry.set(mnemonic.toUpperCase(), operands);
  outputOperandMetadataRegistry.set(mnemonic.toUpperCase(), outputs);
  operandLabelRegistry.set(
    mnemonic.toUpperCase(),
    operands.map((operand) => operand.label),
  );
}

/** Get operand labels for a mnemonic. Falls back to generic Arg labels. */
export function getOperandLabel(mnemonic: string, index: number): string {
  const operand = getOperandMetadata(mnemonic, index);
  if (operand?.label) {
    return operand.label;
  }
  return `Arg ${index + 1}`;
}

export function getOperandMetadata(mnemonic: string, index: number): OperandMetadata | undefined {
  const operands = operandMetadataRegistry.get(mnemonic.toUpperCase());
  return operands?.[index];
}

export function getOutputOperandMetadata(mnemonic: string): OperandMetadata[] {
  return outputOperandMetadataRegistry.get(mnemonic.toUpperCase()) ?? [];
}

/** Check whether operand labels have been registered for a mnemonic. */
export function hasOperandLabels(mnemonic: string): boolean {
  return operandLabelRegistry.has(mnemonic.toUpperCase());
}

/** Remove registered operand labels for a mnemonic. */
export function unregisterOperandLabels(mnemonic: string): void {
  const key = mnemonic.toUpperCase();
  operandLabelRegistry.delete(key);
  operandMetadataRegistry.delete(key);
  outputOperandMetadataRegistry.delete(key);
}

/** Return all mnemonics that have custom operand labels. */
export function getRegisteredOperandMnemonics(): string[] {
  return Array.from(operandLabelRegistry.keys());
}
