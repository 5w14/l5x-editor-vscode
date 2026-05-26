import * as React from "react";
import { instructionCatalog } from "../instruction-catalog";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import type { InstructionRendererContext } from "./types";
import {
  getOperandLabel,
  getOperandMetadata,
  getOutputOperandMetadata,
  hasInstructionRenderer,
  hasOperandLabels,
} from "./registry";

const catalogMnemonics = new Set(instructionCatalog.map((item) => item.mnemonic.toUpperCase()));

export function BoxRenderer({
  actions,
  instruction,
  tagValues,
  isEditing,
  editingOperandIndex,
  onCommit,
  onCancel,
}: InstructionRendererContext): React.ReactElement {
  const [operands, setOperands] = React.useState(instruction.operands);
  const allowOperandCountEdits =
    !catalogMnemonics.has(instruction.mnemonic.toUpperCase()) &&
    !hasInstructionRenderer(instruction.mnemonic) &&
    !hasOperandLabels(instruction.mnemonic);

  React.useEffect(() => {
    setOperands(instruction.operands);
  }, [instruction.operands]);

  function commit(): void {
    onCommit({ ...instruction, operands });
  }

  function cancel(): void {
    setOperands(instruction.operands);
    onCancel();
  }

  function setOperand(index: number, value: string): void {
    const next = [...operands];
    next[index] = value;
    setOperands(next);
  }

  function addOperand(): void {
    setOperands([...operands, ""]);
  }

  function removeOperand(index: number): void {
    setOperands(operands.filter((_, operandIndex) => operandIndex !== index));
  }

  if (isEditing) {
    return (
      <div className="ladder-symbol ladder-symbol-box">
        {actions && <span className="ladder-symbol-actions">{actions}</span>}
        <span className="ladder-box-title">{instruction.mnemonic}</span>
        {operands.map((operand, index) => (
          <span
            className={[
              "ladder-box-row",
              getOperandMetadata(instruction.mnemonic, index)?.usage === "output"
                ? "ladder-box-row-output"
                : "",
              allowOperandCountEdits ? "ladder-box-row-editing" : "",
            ].join(" ")}
            key={index}
          >
            <span className="ladder-box-label">{getOperandLabel(instruction.mnemonic, index)}</span>
            <Input
              autoFocus={index === (editingOperandIndex ?? 0)}
              className="ladder-inline-input"
              onChange={(event) => setOperand(index, event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) commit();
                if (event.key === "Escape") cancel();
              }}
              value={operand}
            />
            {allowOperandCountEdits && (
              <Button
                aria-label={`Remove ${getOperandLabel(instruction.mnemonic, index)}`}
                className="ladder-box-operand-button"
                onClick={() => removeOperand(index)}
                title="Remove argument"
                type="button"
                variant="ghost"
                size="sm"
              >
                -
              </Button>
            )}
          </span>
        ))}
        <span className="ladder-box-edit-actions">
          {allowOperandCountEdits && (
            <Button
              aria-label="Add argument"
              className="ladder-box-edit-button ladder-box-edit-button-add"
              onClick={addOperand}
              title="Add argument"
              type="button"
              variant="secondary"
              size="icon"
            >
              +
            </Button>
          )}
          <Button
            aria-label="Cancel edit"
            className="ladder-box-edit-button"
            onClick={cancel}
            title="Cancel edit"
            type="button"
            variant="outline"
            size="icon"
          >
            x
          </Button>
          <Button
            aria-label="Apply edit"
            className="ladder-box-edit-button"
            onClick={commit}
            title="Apply edit"
            type="button"
            size="icon"
          >
            v
          </Button>
        </span>
      </div>
    );
  }

  return (
    <div className="ladder-symbol ladder-symbol-box">
      {actions && <span className="ladder-symbol-actions">{actions}</span>}
      <span className="ladder-box-title">{instruction.mnemonic}</span>
      {instruction.operands.map((operand, index) => {
        const metadata = getOperandMetadata(instruction.mnemonic, index);
        if (metadata?.usage === "output") return null;
        return (
          <span
            className={[
              "ladder-box-row",
              metadata?.usage === "inout" ? "ladder-box-row-inout" : "",
            ].join(" ")}
            data-ladder-operand-index={index}
            key={index}
          >
            <span className="ladder-box-label">
              {metadata?.label ?? getOperandLabel(instruction.mnemonic, index)}
            </span>
            <strong
              className="ladder-box-operand"
              data-ladder-operand-index={index}
              title={operand}
            >
              {operand}
            </strong>
          </span>
        );
      })}
      <OutputOperandList mnemonic={instruction.mnemonic} tagValues={tagValues} />
    </div>
  );
}

function OutputOperandList({
  mnemonic,
  tagValues,
}: {
  mnemonic: string;
  tagValues?: Record<string, string | undefined>;
}): React.ReactElement | null {
  const outputs = getOutputOperandMetadata(mnemonic);

  if (outputs.length === 0) return null;

  return (
    <span className="ladder-box-output-list">
      {outputs.map((output) => {
        const active = isTruthyTagValue(resolveTagValue(output.label, tagValues));
        return (
          <span
            className={[
              "ladder-box-output-item",
              active ? "ladder-box-output-item-active" : "",
            ].join(" ")}
            key={output.label}
            title={output.label}
          >
            {output.label}
          </span>
        );
      })}
    </span>
  );
}

function resolveTagValue(
  reference: string,
  tagValues: Record<string, string | undefined> | undefined,
): string | undefined {
  if (!tagValues) return undefined;
  const trimmed = reference.trim();
  const baseTag = trimmed.replace(/\[[^\]]+\]/g, "").split(".")[0];
  return tagValues[trimmed] ?? (baseTag ? tagValues[baseTag] : undefined);
}

function isTruthyTagValue(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "true" || normalized === "1";
}
