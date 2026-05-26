import type { RoutineNode } from "../documents/l5xSerializer";

export interface LadderSemanticDiffResult {
  routineName: string;
  summary: {
    added: number;
    removed: number;
    changed: number;
    moved: number;
    commentChanges: number;
  };
  added: string[];
  removed: string[];
  changed: Array<{ before: string; after: string }>;
}

export function diffRoutines(before: RoutineNode, after: RoutineNode): LadderSemanticDiffResult {
  const beforeByNumber = new Map(before.rungs.map((rung) => [rung.number, rung.text]));
  const afterByNumber = new Map(after.rungs.map((rung) => [rung.number, rung.text]));
  const added = [...afterByNumber.entries()]
    .filter(([number]) => !beforeByNumber.has(number))
    .map(([, text]) => text);
  const removed = [...beforeByNumber.entries()]
    .filter(([number]) => !afterByNumber.has(number))
    .map(([, text]) => text);
  const changed = [...afterByNumber.entries()]
    .filter(([number, text]) => beforeByNumber.has(number) && beforeByNumber.get(number) !== text)
    .map(([number, text]) => ({ before: beforeByNumber.get(number) ?? "", after: text }));

  return {
    routineName: after.name,
    summary: {
      added: added.length,
      removed: removed.length,
      changed: changed.length,
      moved: 0,
      commentChanges: 0,
    },
    added,
    removed,
    changed,
  };
}
