import * as React from "react";
import type { PlcDocumentMessage } from "../types";
import { RungList } from "./instruction-rail";

interface Props {
  data: PlcDocumentMessage | undefined;
  routineId?: string;
}

export function LadderEditor({ data, routineId }: Props): React.ReactElement {
  const routines = [
    ...(data?.programs.flatMap((program) => program.routines) ?? []),
    ...(data?.aois.flatMap((aoi) => aoi.routines) ?? []),
  ];
  const selectedRoutine = routines.find((routine) => routine.id === routineId) ?? routines[0];
  const owner = selectedRoutine?.programName ?? selectedRoutine?.aoiName ?? data?.controller.name;
  const tagValues = React.useMemo(() => {
    const values: Record<string, string | undefined> = {};
    for (const tag of data?.tags.controller ?? []) {
      values[tag.name] = tag.value;
    }
    for (const program of data?.programs ?? []) {
      for (const tag of program.tags) {
        values[tag.name] = tag.value;
        values[`${program.name}.${tag.name}`] = tag.value;
      }
    }
    return values;
  }, [data]);

  return (
    <section className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] bg-background">
      <div className="border-b border-border px-2 py-1.5 text-muted-foreground">
        {selectedRoutine
          ? `${owner ?? "Routine"} / ${selectedRoutine.name} - ${selectedRoutine.type} - ${
              selectedRoutine.type === "ST"
                ? selectedRoutine.stLines.length
                : selectedRoutine.rungs.length
            } ${selectedRoutine.type === "ST" ? "lines" : "rungs"}`
          : "No routine"}
      </div>
      <div className="h-full min-h-0 overflow-auto overscroll-contain">
        {selectedRoutine ? (
          <RungList
            aois={data?.aois}
            breakpoints={data?.ladderDebug?.breakpoints ?? {}}
            currentInstructionId={data?.ladderDebug?.currentInstructionId}
            instructionSources={data?.ladderDebug?.instructions ?? {}}
            routineId={selectedRoutine.id}
            rungs={selectedRoutine.rungs}
            tagValues={tagValues}
          />
        ) : (
          <div className="m-2 border border-border p-3 text-muted-foreground">
            No RLL routines were found in this L5X.
          </div>
        )}
      </div>
    </section>
  );
}
