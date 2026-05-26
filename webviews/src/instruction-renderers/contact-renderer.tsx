import * as React from "react";
import { Input } from "../components/ui/input";
import type { InstructionRendererContext } from "./types";
import { InstructionIcon } from "./instruction-icon";
import { getInstructionIcon } from "./instruction-icons";

export function ContactRenderer({
  actions,
  instruction,
  isEditing,
  onCommit,
  onCancel,
}: InstructionRendererContext): React.ReactElement {
  const [tag, setTag] = React.useState(instruction.operands[0] ?? "");
  const mnemonic = instruction.mnemonic.toUpperCase();
  const icon = getInstructionIcon(mnemonic) ?? getInstructionIcon("XIC");
  const symbolClass = ["ladder-symbol", "ladder-symbol-inline", "ladder-symbol-contact"].join(" ");
  const cancelingRef = React.useRef(false);

  React.useEffect(() => {
    setTag(instruction.operands[0] ?? "");
  }, [instruction.operands]);

  function commit(): void {
    onCommit({ ...instruction, operands: [tag] });
  }

  function cancel(): void {
    cancelingRef.current = true;
    setTag(instruction.operands[0] ?? "");
    onCancel();
    window.setTimeout(() => {
      cancelingRef.current = false;
    }, 0);
  }

  if (isEditing) {
    return (
      <div className={symbolClass}>
        {actions && <span className="ladder-symbol-actions">{actions}</span>}
        <InstructionIcon alt={`${mnemonic} contact`} svg={icon?.svg ?? ""} />
        <Input
          autoFocus
          className="ladder-inline-input"
          onBlur={() => {
            if (!cancelingRef.current) commit();
          }}
          onChange={(event) => setTag(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
            if (event.key === "Escape") cancel();
          }}
          value={tag}
        />
        <span className="ladder-symbol-name">{instruction.mnemonic}</span>
      </div>
    );
  }

  return (
    <div className={symbolClass}>
      {actions && <span className="ladder-symbol-actions">{actions}</span>}
      <InstructionIcon alt={`${mnemonic} contact`} svg={icon?.svg ?? ""} />
      <span className="ladder-symbol-operands" data-ladder-operand-index={0}>
        {instruction.operands[0] || " "}
      </span>
      <span className="ladder-symbol-name">{instruction.mnemonic}</span>
    </div>
  );
}
