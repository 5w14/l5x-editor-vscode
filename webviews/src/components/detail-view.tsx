import * as React from "react";
import type { DataTypeNode, ModuleNode } from "../types";
import { Input } from "./ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

export function DataTypeDetail({
  dataType,
}: {
  dataType: DataTypeNode | undefined;
}): React.ReactElement {
  const [query, setQuery] = React.useState("");
  if (!dataType) {
    return <Empty label="Data type could not be resolved." />;
  }
  const members = query
    ? dataType.members.filter((member) =>
        [
          member.name,
          member.dataType,
          member.dimensions,
          member.radix,
          member.hidden,
          member.target,
          member.bitNumber,
          member.externalAccess,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase()),
      )
    : dataType.members;

  return (
    <section className="grid h-full grid-rows-[auto_minmax(0,1fr)] bg-background">
      <div className="border-b border-border p-2">
        <Input
          className="max-w-md"
          placeholder={`Filter ${dataType.members.length} members`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className="h-full min-h-0 overflow-auto overscroll-contain">
        <Table>
          <TableHeader className="sticky top-0 bg-background">
            <TableRow className="hover:bg-transparent">
              <TableHead>Member</TableHead>
              <TableHead>Data Type</TableHead>
              <TableHead>Dimensions</TableHead>
              <TableHead>Radix</TableHead>
              <TableHead>Hidden</TableHead>
              <TableHead>Target</TableHead>
              <TableHead>Bit</TableHead>
              <TableHead>Access</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((member) => (
              <TableRow key={`${member.name}:${member.bitNumber ?? ""}`}>
                <TableCell className="font-medium">{member.name}</TableCell>
                <TableCell className="font-mono">{member.dataType}</TableCell>
                <TableCell>{member.dimensions ?? ""}</TableCell>
                <TableCell>{member.radix ?? ""}</TableCell>
                <TableCell>{member.hidden ?? ""}</TableCell>
                <TableCell>{member.target ?? ""}</TableCell>
                <TableCell>{member.bitNumber ?? ""}</TableCell>
                <TableCell>{member.externalAccess ?? ""}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

export function ModuleDetail({ module }: { module: ModuleNode | undefined }): React.ReactElement {
  if (!module) {
    return <Empty label="Module could not be resolved." />;
  }

  return (
    <section className="h-full min-h-0 overflow-auto overscroll-contain bg-background p-2">
      <div className="grid max-w-3xl grid-cols-[160px_1fr] border border-border">
        <Field label="Name" value={module.name} />
        <Field label="Catalog" value={module.catalogNumber} />
        <Field label="Revision" value={[module.major, module.minor].filter(Boolean).join(".")} />
        <Field label="Inhibited" value={module.inhibited} />
        <Field label="Major Fault" value={module.majorFault} />
      </div>
      <Table className="mt-2 max-w-3xl">
        <TableHeader>
          <TableRow className="border border-border hover:bg-transparent">
            <TableHead>Port</TableHead>
            <TableHead>Address</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Upstream</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {module.ports.map((port) => (
            <TableRow key={port.id} className="border border-border">
              <TableCell>{port.id}</TableCell>
              <TableCell>{port.address ?? ""}</TableCell>
              <TableCell>{port.type ?? ""}</TableCell>
              <TableCell>{port.upstream ?? ""}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

function Field({ label, value }: { label: string; value: string | undefined }): React.ReactElement {
  return (
    <>
      <div className="border-b border-r border-border px-2 py-1.5 text-muted-foreground">
        {label}
      </div>
      <div className="border-b border-border px-2 py-1.5 font-mono">{value ?? ""}</div>
    </>
  );
}

function Empty({ label }: { label: string }): React.ReactElement {
  return <section className="flex h-full items-center px-3 text-muted-foreground">{label}</section>;
}
