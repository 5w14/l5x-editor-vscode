import * as React from "react";
import type { AoiNode } from "../types";
import { Input } from "./ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { RungList } from "./instruction-rail";

export function AoiEditor({ aoi }: { aoi: AoiNode | undefined }): React.ReactElement {
  const [logicQuery, setLogicQuery] = React.useState("");
  const [tableQuery, setTableQuery] = React.useState("");
  const routine = aoi?.routines.find((item) => item.type === "RLL") ?? aoi?.routines[0];
  const filteredRungs =
    routine && logicQuery
      ? routine.rungs.filter((rung) =>
          `${rung.number} ${rung.text}`.toLowerCase().includes(logicQuery.toLowerCase()),
        )
      : routine?.rungs;
  const parameterRows = (aoi?.parameters ?? [])
    .map((parameter) => [
      parameter.name,
      parameter.usage ?? "",
      parameter.dataType,
      parameter.required ?? "",
      parameter.visible ?? "",
    ])
    .filter((row) => !tableQuery || row.join(" ").toLowerCase().includes(tableQuery.toLowerCase()));
  const localTagRows = (aoi?.localTags ?? [])
    .map((tag) => [tag.name, tag.dataType, tag.radix ?? "", tag.externalAccess ?? ""])
    .filter((row) => !tableQuery || row.join(" ").toLowerCase().includes(tableQuery.toLowerCase()));

  if (!aoi) {
    return (
      <section className="flex h-full items-center px-3 text-muted-foreground">
        AOI could not be resolved.
      </section>
    );
  }

  return (
    <section className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)_190px] overflow-hidden bg-background text-foreground">
      <div className="grid grid-cols-2 gap-2 border-b border-border p-2">
        <Input
          placeholder="Filter AOI logic"
          value={logicQuery}
          onChange={(event) => setLogicQuery(event.target.value)}
        />
        <Input
          placeholder="Filter parameters and local tags"
          value={tableQuery}
          onChange={(event) => setTableQuery(event.target.value)}
        />
      </div>
      <section className="h-full min-h-0 overflow-auto overscroll-contain">
        {routine ? (
          routine.type === "ST" ? (
            <div className="m-2 border border-border p-3 text-muted-foreground">
              Structured Text routines open in the VS Code text editor.
            </div>
          ) : (
            <RungList routineId={routine.id} rungs={filteredRungs ?? []} />
          )
        ) : (
          <div className="m-2 border border-border p-3 text-muted-foreground">
            No AOI ladder routine found.
          </div>
        )}
      </section>
      <section className="grid min-h-0 grid-cols-2 border-t border-border bg-background">
        <AoiTable columns={["Name", "Usage", "Type", "Required", "Visible"]} rows={parameterRows} />
        <AoiTable columns={["Local Tag", "Type", "Radix", "Access"]} rows={localTagRows} />
      </section>
    </section>
  );
}

function AoiTable({ columns, rows }: { columns: string[]; rows: string[][] }): React.ReactElement {
  return (
    <div className="h-full min-h-0 overflow-auto overscroll-contain border-r border-border last:border-r-0">
      <Table>
        <TableHeader className="sticky top-0 bg-background">
          <TableRow className="hover:bg-transparent">
            {columns.map((column) => (
              <TableHead key={column}>{column}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, index) => (
            <TableRow key={index}>
              {row.map((cell, cellIndex) => (
                <TableCell key={cellIndex}>{cell}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
