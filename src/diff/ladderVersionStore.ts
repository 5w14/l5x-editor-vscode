import type { RoutineNode } from "../documents/l5xSerializer";

export class LadderVersionStore {
  private readonly baselines = new Map<string, RoutineNode>();

  setBaseline(key: string, routine: RoutineNode): void {
    this.baselines.set(key, structuredClone(routine));
  }

  getBaseline(key: string): RoutineNode | undefined {
    return this.baselines.get(key);
  }
}
