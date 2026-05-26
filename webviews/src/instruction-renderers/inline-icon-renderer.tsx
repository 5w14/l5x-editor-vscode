import * as React from "react";
import { Input } from "../components/ui/input";
import type { InstructionRendererContext } from "./types";
import { InstructionIcon } from "./instruction-icon";
import { getInstructionIcon } from "./instruction-icons";

export function InlineIconRenderer({
  actions,
  instruction,
  isEditing,
  onCommit,
  onCancel,
}: InstructionRendererContext): React.ReactElement {
  const [operands, setOperands] = React.useState(instruction.operands);
  const mnemonic = instruction.mnemonic.toUpperCase();
  const icon = getInstructionIcon(mnemonic);
  const iconKind = icon?.kind === "coil" ? "coil" : "contact";
  const symbolClass = ["ladder-symbol", "ladder-symbol-inline", `ladder-symbol-${iconKind}`].join(
    " ",
  );
  const canEdit = operands.length > 0;
  const cancelingRef = React.useRef(false);

  React.useEffect(() => {
    setOperands(instruction.operands);
  }, [instruction.operands]);

  function commit(): void {
    onCommit({ ...instruction, operands });
  }

  function cancel(): void {
    cancelingRef.current = true;
    setOperands(instruction.operands);
    onCancel();
    window.setTimeout(() => {
      cancelingRef.current = false;
    }, 0);
  }

  function setOperand(value: string): void {
    const next = [...operands];
    next[0] = value;
    setOperands(next);
  }

  if (isEditing && canEdit) {
    return (
      <div className={symbolClass}>
        {actions && <span className="ladder-symbol-actions">{actions}</span>}
        <InstructionIcon alt={`${mnemonic} instruction`} svg={icon?.svg ?? ""} />
        <Input
          autoFocus
          className="ladder-inline-input"
          onBlur={() => {
            if (!cancelingRef.current) commit();
          }}
          onChange={(event) => setOperand(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
            if (event.key === "Escape") cancel();
          }}
          value={operands[0] ?? ""}
        />
        <span className="ladder-symbol-name">{instruction.mnemonic}</span>
      </div>
    );
  }

  return (
    <div className={symbolClass}>
      {actions && <span className="ladder-symbol-actions">{actions}</span>}
      <InstructionIcon alt={`${mnemonic} instruction`} svg={icon?.svg ?? ""} />
      <span className="ladder-symbol-operands" data-ladder-operand-index={0}>
        {instruction.operands[0] || " "}
      </span>
      <span className="ladder-symbol-name">{instruction.mnemonic}</span>
    </div>
  );
}
