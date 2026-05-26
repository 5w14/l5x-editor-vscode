import * as React from "react";

export interface InstructionSource {
  id: string;
  mnemonic: string;
  operands: string[];
  path: string;
  sourceUri: string;
  line: number;
  start: number;
  end: number;
}

export interface InstructionSegment {
  kind: "instruction";
  debugId?: string;
  debugPath?: string;
  mnemonic: string;
  operands: string[];
}

export interface BranchSegment {
  kind: "branch";
  lanes: RailSegment[][];
}

export type RailSegment = InstructionSegment | BranchSegment;

export interface InstructionRendererContext {
  instruction: InstructionSegment;
  source?: InstructionSource;
  actions?: React.ReactNode;
  tagValues?: Record<string, string | undefined>;
  isEditing: boolean;
  editingOperandIndex?: number;
  onStartEdit: () => void;
  onCommit: (next: InstructionSegment) => void;
  onCancel: () => void;
  onOpenSource?: () => void;
}

export type InstructionRenderer = React.ComponentType<InstructionRendererContext>;
