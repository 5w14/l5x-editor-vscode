import * as React from "react";

interface InstructionIconProps {
  alt: string;
  svg: string;
}

export function InstructionIcon({ alt, svg }: InstructionIconProps): React.ReactElement {
  return (
    <span
      aria-label={alt}
      className="ladder-symbol-icon"
      dangerouslySetInnerHTML={{ __html: svg }}
      role="img"
    />
  );
}
