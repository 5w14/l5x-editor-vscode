import * as React from "react";
import type { DataTypeNode, PlcDocumentMessage, PlcTag } from "../types";
import { vscodeApi } from "../vscodeApi";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Bug, Check, ChevronsUpDown, Copy, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Switch } from "./ui/switch";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

interface TagRow { id:string; name:string; scope:string; tagType:string; dataType:string; radix:string; alias:string; dimensions:string; access:string; value:string; constant:string; depth:number; expandable:boolean; editable?:PlcTag; }
type Draft = { name:string; tagType:string; dataType:string; value:string; externalAccess:string; constant:boolean };
const tagTypes = ["Base", "Alias", "Produced", "Consumed", "Custom"];
const dataTypeDefaults = ["BOOL", "SINT", "INT", "DINT", "REAL", "TIMER", "COUNTER", "CONTROL", "Custom..."];
const accessOptions = ["Read/Write", "Read Only", "None"];
function breakpointKey(path: string, access: "write" | "change"): string { return `${path}:${access}`; }

export function TagTable({ data, programName, tagBreakpoints }: { data: PlcDocumentMessage | undefined; programName?: string; tagBreakpoints: Array<{ path: string; access?: "write" | "change" }> }): React.ReactElement {
  const [query, setQuery] = React.useState("");
  const [findQuery, setFindQuery] = React.useState("");
  const [findCursor, setFindCursor] = React.useState(0);
  const [expanded, setExpanded] = React.useState<Set<string>>(() => new Set());
  const [editing, setEditing] = React.useState<PlcTag | undefined>();
  const [creating, setCreating] = React.useState(false);
  const [selectedRowId, setSelectedRowId] = React.useState<string>();
  const tagBreakpointKeys = React.useMemo(() => new Set(tagBreakpoints.map((breakpoint) => breakpointKey(breakpoint.path, breakpoint.access ?? "write"))), [tagBreakpoints]);
  const tags = programName ? (data?.tags.programs[programName] ?? []) : (data?.tags.controller ?? []);
  const dataTypes = React.useMemo(() => new Map((data?.dataTypes ?? []).map((dt) => [dt.name, dt])), [data?.dataTypes]);
  const existingNames = React.useMemo(() => new Set(tags.map((tag) => tag.name.toLowerCase())), [tags]);
  const rows = React.useMemo(() => buildRows(tags, dataTypes, expanded).filter((row) => matchesQuery(row, query, dataTypes)), [dataTypes, expanded, query, tags]);
  const findMatches = React.useMemo(() => {
    const needle = findQuery.trim().toLowerCase();
    if (!needle) return [];
    return rows.filter((row) => rowText(row).toLowerCase().includes(needle));
  }, [findQuery, rows]);
  const selectedRow = React.useMemo(() => rows.find((row) => row.id === selectedRowId), [rows, selectedRowId]);

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented || isEditableEventTarget(event.target)) return;
      const key = event.key.toLowerCase();
      const command = event.ctrlKey || event.metaKey;
      if (command && key === "f") {
        event.preventDefault();
        document.querySelector<HTMLInputElement>(".tag-find-input")?.focus();
      } else if (command && key === "c" && selectedRow) {
        event.preventDefault();
        void copyText(rowText(selectedRow));
      } else if (command && key === "z") {
        event.preventDefault();
        vscodeApi.postMessage({ type: event.shiftKey ? "redo" : "undo" });
      } else if (command && key === "y") {
        event.preventDefault();
        vscodeApi.postMessage({ type: "redo" });
      }
    }
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [selectedRow]);

  React.useEffect(() => {
    setFindCursor(0);
  }, [findQuery]);

  React.useEffect(() => {
    const match = findMatches[findCursor % Math.max(findMatches.length, 1)];
    if (!match) return;
    setSelectedRowId(match.id);
    document.querySelector<HTMLElement>(`[data-tag-row-id="${cssEscape(match.id)}"]`)?.scrollIntoView({ block: "center", inline: "nearest" });
  }, [findCursor, findMatches]);

  function toggle(row: TagRow): void { if (!row.expandable) return; setExpanded((cur) => { const next = new Set(cur); next.has(row.id) ? next.delete(row.id) : next.add(row.id); return next; }); }
  function hasBreakpoint(path: string): boolean { return tagBreakpointKeys.has(breakpointKey(path, "write")) || tagBreakpointKeys.has(breakpointKey(path, "change")); }
  function toggleBreakpoint(path: string, access: "write" | "change"): void { vscodeApi.postMessage({ type: tagBreakpointKeys.has(breakpointKey(path, access)) ? "removeTagBreakpoint" : "addTagBreakpoint", path, access }); }

  return <section className="grid h-full grid-rows-[auto_minmax(0,1fr)] bg-background">
    <div className="flex items-center gap-2 border-b border-border p-2">
      <Input className="max-w-md" placeholder={`Filter ${tags.length} tags`} value={query} onChange={(e) => setQuery(e.target.value)} />
      <Button type="button" onClick={() => setCreating(true)} className="h-8">+ Tag</Button>
      <div className="ml-auto flex items-center gap-1">
        <Search aria-hidden="true" className="text-muted-foreground" size={14} />
        <Input className="tag-find-input h-8 w-52" placeholder="Find" value={findQuery} onChange={(e) => setFindQuery(e.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && findMatches.length > 0) { event.preventDefault(); setFindCursor((current) => event.shiftKey ? (current - 1 + findMatches.length) % findMatches.length : (current + 1) % findMatches.length); } }} />
        {findQuery && <span className="min-w-16 text-xs text-muted-foreground">{findMatches.length === 0 ? "No results" : `${(findCursor % findMatches.length) + 1}/${findMatches.length}`}</span>}
        <Button type="button" variant="ghost" size="sm" disabled={!selectedRow} title="Copy selected row" onClick={() => selectedRow && void copyText(rowText(selectedRow))}><Copy aria-hidden="true" size={14} /></Button>
      </div>
      <span className="text-xs text-muted-foreground">Double-click an editable tag row to edit its definition. Module I/O tags are read-only.</span>
    </div>
    <div className="h-full min-h-0 overflow-auto overscroll-contain">
      <Table><TableHeader className="sticky top-0 z-10 bg-background"><TableRow className="hover:bg-transparent">
        <TableHead className="w-[34%]">Name</TableHead><TableHead>Scope</TableHead><TableHead>Tag Type</TableHead><TableHead>Value</TableHead><TableHead>Radix</TableHead><TableHead>Data Type</TableHead><TableHead>Access</TableHead><TableHead>Const</TableHead>
      </TableRow></TableHeader><TableBody>{rows.map((row) => <TableRow key={row.id} data-tag-row-id={row.id} data-state={selectedRowId === row.id ? "selected" : undefined} className="group" onClick={() => setSelectedRowId(row.id)} onDoubleClick={() => row.editable ? setEditing(row.editable) : toggle(row)}>
        <TableCell className="font-medium"><div className="flex items-center gap-2"><Button type="button" variant="ghost" className="grid h-auto min-w-0 flex-1 grid-cols-[1rem_1fr] justify-start px-0 py-0 text-left text-foreground hover:bg-transparent" style={{ paddingLeft: `${row.depth * 18}px` }} onClick={() => toggle(row)}><span className="text-muted-foreground">{row.expandable ? (expanded.has(row.id) ? "▾" : "▸") : ""}</span><span className="truncate">{row.name}</span></Button><Popover><PopoverTrigger asChild><Button type="button" variant="ghost" className={cn("h-7 w-7 shrink-0 p-0 transition-opacity data-[state=open]:opacity-100", hasBreakpoint(row.name) ? "text-destructive opacity-100" : "opacity-0 group-hover:opacity-100")} title={`Debugger breakpoints for ${row.name}`} onClick={(event) => event.stopPropagation()}><Bug className="h-3.5 w-3.5" /></Button></PopoverTrigger><PopoverContent align="end" className="w-64 p-2" onClick={(event) => event.stopPropagation()}><div className="mb-2 px-2 text-xs text-muted-foreground">Breakpoints for <span className="font-mono text-foreground">{row.name}</span></div><div className="grid gap-1"><Button type="button" variant="ghost" className="h-8 justify-start gap-2" onClick={() => toggleBreakpoint(row.name, "write")}><span className="w-4">{tagBreakpointKeys.has(breakpointKey(row.name, "write")) ? "✓" : ""}</span>Write</Button><Button type="button" variant="ghost" className="h-8 justify-start gap-2" onClick={() => toggleBreakpoint(row.name, "change")}><span className="w-4">{tagBreakpointKeys.has(breakpointKey(row.name, "change")) ? "✓" : ""}</span>Change / monitor value</Button></div></PopoverContent></Popover></div></TableCell>
        <TableCell>{row.scope}</TableCell><TableCell>{row.tagType}</TableCell><TableCell className="max-w-[260px] truncate font-mono">{row.value}</TableCell><TableCell>{row.radix}</TableCell><TableCell className="font-mono">{row.dataType}</TableCell><TableCell>{row.access}</TableCell><TableCell>{row.constant}</TableCell>
      </TableRow>)}</TableBody></Table>
    </div>
    {(creating || editing) && <TagDialog tag={editing} dataTypes={data?.dataTypes ?? []} existingNames={existingNames} onClose={() => { setCreating(false); setEditing(undefined); }} onSave={(draft) => { if (editing) vscodeApi.postMessage({ type: "updateTag", tagId: editing.id, tag: toMessage(draft) }); else vscodeApi.postMessage({ type: "createTag", tag: toMessage(draft) }); setCreating(false); setEditing(undefined); }} onDelete={editing ? () => { vscodeApi.postMessage({ type: "deleteTag", tagId: editing.id }); setCreating(false); setEditing(undefined); } : undefined} />}
  </section>;
}

function TagDialog({ tag, dataTypes, existingNames, onClose, onSave, onDelete }: { tag?: PlcTag; dataTypes: DataTypeNode[]; existingNames:Set<string>; onClose:()=>void; onSave:(draft:Draft)=>void; onDelete?:()=>void }) {
  const [draft, setDraft] = React.useState<Draft>({ name: tag?.name ?? "", tagType: tag?.tagType ?? "Base", dataType: tag?.dataType ?? "DINT", value: tag?.value ?? "", externalAccess: tag?.externalAccess ?? "Read/Write", constant: tag?.constant?.toLowerCase() === "true" });
  const [customDataType, setCustomDataType] = React.useState(tag && !dataTypeDefaults.includes(tag.dataType) && !dataTypes.some((dt) => dt.name === tag.dataType) ? tag.dataType : "");
  const [customTagType, setCustomTagType] = React.useState(tag?.tagType && !tagTypes.includes(tag.tagType) ? tag.tagType : "");
  const invalidName = draft.name.trim().length === 0 || /\s/.test(draft.name);
  const collision = draft.name.toLowerCase() !== tag?.name.toLowerCase() && existingNames.has(draft.name.toLowerCase());
  const invalidTagType = draft.tagType.trim().length === 0;
  const invalidDataType = draft.dataType.trim().length === 0 || draft.dataType === "Custom...";
  const cannotSave = invalidName || collision || invalidTagType || invalidDataType || draft.tagType === "Custom";
  const types = Array.from(new Set([...dataTypeDefaults, ...dataTypes.map((dt) => dt.name), draft.dataType].filter(Boolean)));
  return <div className="tag-dialog fixed inset-0 z-50 grid place-items-center bg-background/75 p-4 backdrop-blur-sm"><div className="w-full max-w-lg rounded-lg border border-border bg-card p-4 shadow-2xl">
    <div className="mb-4"><h2 className="text-lg font-semibold">{tag ? "Edit tag" : "Create required tag"}</h2><p className="text-sm text-muted-foreground">Changes are applied to the L5X editor and mark the document dirty until saved.</p></div>
    <div className="grid gap-3">
      <label className="grid gap-1 text-sm">Tag name<Input value={draft.name} onChange={(e)=>setDraft({...draft,name:e.target.value.replace(/\s+/g, "")})}/>{invalidName && <span className="text-xs text-destructive">Name is required and cannot contain spaces.</span>}{collision && <span className="text-xs text-destructive">A tag with this name already exists.</span>}</label>
      <div className="grid gap-1 text-sm"><span>Tag type</span><ToggleGroup type="single" value={tagTypes.includes(draft.tagType) ? draft.tagType : "Custom"} onValueChange={(tagType)=>tagType && setDraft({...draft,tagType: tagType === "Custom" ? customTagType : tagType})} className="w-full rounded-md border border-border bg-transparent p-1">{tagTypes.map((tagType)=><ToggleGroupItem key={tagType} value={tagType} className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=off]:text-muted-foreground">{tagType}</ToggleGroupItem>)}</ToggleGroup>{(!tagTypes.includes(draft.tagType) || draft.tagType === "Custom") && <Input placeholder="Custom tag type" value={customTagType} onChange={(e)=>{ setCustomTagType(e.target.value); setDraft({...draft, tagType:e.target.value}); }}/>}</div>
      <label className="grid gap-1 text-sm">Data type<DataTypeCombobox value={draft.dataType} options={types} onValueChange={(dataType)=>setDraft({...draft,dataType})}/>{(!types.includes(draft.dataType) || draft.dataType === "Custom...") && <Input placeholder="Custom data type" value={customDataType} onChange={(e)=>{ setCustomDataType(e.target.value); setDraft({...draft, dataType:e.target.value}); }}/>}</label>
      <label className="grid gap-1 text-sm">Default value<Input value={draft.value} onChange={(e)=>setDraft({...draft,value:e.target.value})}/></label>
      <div className="grid gap-1 text-sm"><span>External access</span><ToggleGroup type="single" value={draft.externalAccess} onValueChange={(externalAccess)=>externalAccess && setDraft({...draft,externalAccess})} className="w-full rounded-md border border-border bg-transparent p-1">{accessOptions.map((access)=><ToggleGroupItem key={access} value={access} className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=off]:text-muted-foreground">{access}</ToggleGroupItem>)}</ToggleGroup></div>
      <div className="flex items-center gap-3 text-sm"><Switch checked={draft.constant} onCheckedChange={(constant)=>setDraft({...draft,constant})} id="tag-constant"/><label htmlFor="tag-constant">Constant</label></div>
    </div>
    <div className="mt-5 flex justify-end gap-2">{onDelete && <Button type="button" variant="destructive" onClick={onDelete}>Delete</Button>}<Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="button" disabled={cannotSave} onClick={()=>onSave(draft)}>{tag ? "Apply" : "Create"}</Button></div>
  </div></div>;
}
function DataTypeCombobox({ value, options, onValueChange }: { value: string; options: string[]; onValueChange(value: string): void }): React.ReactElement {
  const [open, setOpen] = React.useState(false);
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild><Button type="button" variant="outline" className="w-full justify-between font-mono font-normal"><span className="truncate">{value || "Select data type..."}</span><ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" /></Button></PopoverTrigger>
    <PopoverContent className="w-[--radix-popover-trigger-width] p-0">
      <Command><CommandInput placeholder="Search data types..." /><CommandList><CommandEmpty>No data type found.</CommandEmpty><CommandGroup>{options.map((option) => <CommandItem key={option} value={option} onSelect={(selected) => { onValueChange(selected); setOpen(false); }}><Check className={cn("mr-2 h-4 w-4", value === option ? "opacity-100" : "opacity-0")} />{option}</CommandItem>)}</CommandGroup></CommandList></Command>
    </PopoverContent>
  </Popover>;
}

function toMessage(d: Draft) { return { name:d.name.trim(), tagType:d.tagType.trim() || undefined, dataType:d.dataType.trim() || "DINT", value:d.value, externalAccess:d.externalAccess, constant: d.constant ? "true" : "false" }; }

function buildRows(tags: PlcTag[], dataTypes: Map<string, DataTypeNode>, expanded: Set<string>): TagRow[] { return tags.flatMap((tag) => buildTagRows(tag, dataTypes, expanded)); }
function buildTagRows(tag: PlcTag, dataTypes: Map<string, DataTypeNode>, expanded: Set<string>): TagRow[] { const type = dataTypes.get(tag.dataType); const dimensions = dimensionCount(tag.dimensions); const value = parseL5kValue(tag.value, dimensions); const expandable = dimensions > 0 || Boolean(type?.members.length); const rows: TagRow[] = [{ id:tag.id, name:tag.name, scope:tag.programName ?? tag.scope, tagType:tag.tagType ?? "", dataType:dimensions > 0 ? `${tag.dataType}[${dimensions}]` : tag.dataType, radix:tag.radix ?? "", alias:tag.aliasFor ?? "", dimensions:tag.dimensions ?? "", access:tag.externalAccess ?? "", constant:tag.constant ?? "", value:expandable ? "{...}" : scalarText(value) || tag.value || "", depth:0, expandable, editable:tag.readOnly ? undefined : tag }]; if (!expanded.has(tag.id)) return rows; if (type) rows.push(...buildMemberRows(tag.name, tag.id, type, value, dataTypes, expanded, 1)); return rows; }
function buildMemberRows(baseName:string, parentId:string, type:DataTypeNode, parentValue:unknown, dataTypes:Map<string,DataTypeNode>, expanded:Set<string>, depth:number):TagRow[] { return visibleMembers(type).flatMap((member,index)=>{ const memberType=dataTypes.get(member.dataType); const memberValue=isRecord(parentValue)?parentValue[member.name]:(Array.isArray(parentValue)?parentValue[index]:undefined); const memberId=`${parentId}.${member.name}`; const expandable=Boolean(memberType?.members.length); const row:TagRow={ id:memberId,name:`${baseName}.${member.name}`,scope:"",tagType:"",dataType:displayMemberType(member),radix:member.radix??"",alias:"",dimensions:member.dimensions??"",access:member.externalAccess??"",constant:"",value:expandable?"{...}":scalarText(memberValue),depth,expandable}; return expandable && expanded.has(memberId) && memberType ? [row, ...buildMemberRows(row.name, memberId, memberType, memberValue, dataTypes, expanded, depth+1)] : [row]; }); }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function visibleMembers(type: DataTypeNode): DataTypeNode["members"] { return type.members.filter((member) => member.hidden !== "true"); }
function displayMemberType(member: DataTypeNode["members"][number]): string { return member.dataType === "BIT" ? "BOOL" : member.dataType; }
function dimensionCount(dimensions: string | undefined): number { if (!dimensions || dimensions === "0") return 0; const first = Number.parseInt(dimensions.split(",")[0] ?? "", 10); return Number.isFinite(first) && first > 0 ? first : 0; }
function matchesQuery(row: TagRow, query: string, dataTypes: Map<string, DataTypeNode>): boolean {
  if (!query) return true;
  const needle = query.toLowerCase();
  const rowText = [row.name,row.scope,row.tagType,row.dataType,row.radix,row.alias,row.dimensions,row.access,row.value].join(" ").toLowerCase();
  if (rowText.includes(needle)) return true;
  return Boolean(row.editable && dataTypeText(row.editable.dataType, dataTypes, new Set()).includes(needle));
}
function dataTypeText(dataTypeName: string, dataTypes: Map<string, DataTypeNode>, seen: Set<string>): string {
  const type = dataTypes.get(dataTypeName);
  if (!type || seen.has(type.name)) return "";
  seen.add(type.name);
  return [
    type.name,
    type.family ?? "",
    type.class ?? "",
    ...type.members.flatMap((member) => [
      member.name,
      member.dataType,
      member.dimensions ?? "",
      member.radix ?? "",
      member.target ?? "",
      member.bitNumber ?? "",
      member.externalAccess ?? "",
      dataTypeText(member.dataType, dataTypes, seen),
    ]),
  ].join(" ").toLowerCase();
}
function rowText(row: TagRow): string {
  return [row.name, row.scope, row.tagType, row.value, row.radix, row.dataType, row.access, row.constant].join("\t");
}
function isEditableEventTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
}
function cssEscape(value: string): string {
  return typeof CSS !== "undefined" && CSS.escape ? CSS.escape(value) : value.replace(/"/g, '\\"');
}
async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  textarea.remove();
}
function scalarText(value: unknown): string { if (Array.isArray(value)) return "{...}"; if (value === undefined || value === null) return ""; return String(value); }
function parseL5kValue(text: string | undefined, expectedArrayLength: number): unknown { if (!text) return undefined; const parsed = parseArrayOrScalar(text.replace(/\s+/g, "")); return expectedArrayLength > 0 ? unwrapArray(parsed, expectedArrayLength) : parsed; }
function unwrapArray(value: unknown, expectedLength: number): unknown { let current = value; while (Array.isArray(current) && current.length === 1 && Array.isArray(current[0]) && current[0].length === expectedLength) current = current[0]; return current; }
function parseArrayOrScalar(text: string): unknown { let index = 0; return parseValue(); function parseValue(): unknown { if (text[index] === "[") return parseArray(); const start = index; while (index < text.length && text[index] !== "," && text[index] !== "]") index++; const token = text.slice(start, index); const number = Number(token); return token !== "" && Number.isFinite(number) ? number : token; } function parseArray(): unknown[] { const items: unknown[] = []; index++; while (index < text.length && text[index] !== "]") { if (text[index] === ",") { index++; continue; } items.push(parseValue()); } if (text[index] === "]") index++; return items; } }
