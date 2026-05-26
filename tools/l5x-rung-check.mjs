#!/usr/bin/env node
import { build } from "esbuild";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const args = parseArgs(process.argv.slice(2));
if (!args.file) {
  console.error("Usage: node tools/l5x-rung-check.mjs <file.L5X> [--all-tasks] [--no-restore-values] [--program Name] [--routine Name] [--rung N|all] [--scans N]");
  process.exit(2);
}

const temp = await mkdtemp(join(tmpdir(), "l5x-rung-check-"));
try {
  const vscodeStub = join(temp, "vscode-stub.js");
  await writeFile(vscodeStub, `export class Diagnostic { constructor(range, message, severity) { this.range = range; this.message = message; this.severity = severity; } }\nexport const DiagnosticSeverity = { Warning: 1 };\nexport class Range { constructor(startLine, startCharacter, endLine, endCharacter) { Object.assign(this, { startLine, startCharacter, endLine, endCharacter }); } }\n`);
  const outfile = join(temp, "runner.mjs");
  await build({
    stdin: { contents: runnerSource(), resolveDir: process.cwd(), loader: "ts" },
    outfile,
    bundle: true,
    format: "esm",
    platform: "node",
    sourcemap: "inline",
    logLevel: "silent",
    plugins: [{
      name: "vscode-stub",
      setup(build) {
        build.onResolve({ filter: /^vscode$/ }, () => ({ path: vscodeStub }));
      },
    }],
  });
  const { run } = await import(pathToFileURL(outfile).href);
  const code = await run({
    file: resolve(args.file),
    program: args.program,
    routine: args.routine,
    rung: args.rung,
    scans: Number(args.scans ?? 1),
    allTasks: Boolean(args["all-tasks"]),
    restoreTagValues: !Boolean(args["no-restore-values"]),
  });
  process.exitCode = code;
} finally {
  await rm(temp, { recursive: true, force: true });
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const item = argv[i];
    if (item.startsWith("--")) {
      const key = item.slice(2);
      if (key === "all-tasks" || key === "no-restore-values") out[key] = true;
      else out[key] = argv[++i] ?? "";
    } else if (!out.file) out.file = item;
  }
  return out;
}

function runnerSource() { return `
import { readFile } from "node:fs/promises";
import { parseL5x } from "./src/documents/l5xSerializer";
import { compileL5xToProgramSource } from "./src/bridge/l5xToProgramSource";
import { createPlcEngine } from "@plc-emulation/core";

export async function run(options) {
  const raw = await readFile(options.file, "utf8");
  const document = parseL5x(raw, options.file);
  const compiled = await compileL5xToProgramSource(document, { isCancellationRequested: false }, undefined, {
    restoreTagValues: options.restoreTagValues,
  });
  const source = structuredClone(compiled.source);
  const selected = [];

  if (options.allTasks) {
    const engine = createPlcEngine();
    const failures = attachFailureLogging(engine);
    try {
      await engine.loadProgram(source);
      for (let i = 0; i < Math.max(1, options.scans || 1); i++) await engine.scan();
    } catch (error) {
      console.error(error?.stack ?? error);
      return 1;
    }
    console.log(JSON.stringify({
      ok: failures.length === 0,
      failures: failures.length,
      minorFaults: failures.minorFaults?.length ?? 0,
      mode: "all-tasks",
      scans: Math.max(1, options.scans || 1),
      restoreTagValues: options.restoreTagValues,
      tasks: source.configuration?.resources?.flatMap((resource) => resource.tasks?.map((task) => task.name) ?? []) ?? [],
      programs: source.programs?.map((program) => program.name) ?? [],
    }, null, 2));
    return failures.length === 0 ? 0 : 1;
  }

  const selectRoutine = (program, routine) => {
    if (options.program && program.name !== options.program) return;
    if (options.routine && routine.name !== options.routine) return;
    const rungs = routine.rungs ?? [];
    const keep = options.rung && options.rung !== "all"
      ? rungs.filter((rung) => String(rung.number ?? rung.name?.replace(/^Rung /, "")) === String(options.rung))
      : rungs;
    if (keep.length) selected.push({ program, routine, keep });
  };

  for (const program of source.programs ?? []) {
    for (const routine of program.routines ?? []) selectRoutine(program, routine);
  }
  for (const pou of source.pous ?? []) {
    for (const routine of pou.body?.routines ?? []) selectRoutine({ id: pou.id, name: String(pou.metadata?.programName ?? pou.metadata?.aoiName ?? pou.name) }, routine);
  }

  if (selected.length === 0) {
    console.error("No matching rung(s). Use --program, --routine, --rung, or --rung all.");
    return 2;
  }

  source.programs = selected.map(({ program, routine, keep }) => ({
    id: program.id,
    name: program.name,
    routines: [{ ...routine, rungs: keep }],
  }));
  source.configuration = undefined;

  const engine = createPlcEngine();
  const failures = attachFailureLogging(engine);

  try {
    await engine.loadProgram(source);
    for (let i = 0; i < Math.max(1, options.scans || 1); i++) await engine.scan();
  } catch (error) {
    console.error(error?.stack ?? error);
    return 1;
  }

  console.log(JSON.stringify({ ok: failures.length === 0, failures: failures.length, minorFaults: failures.minorFaults?.length ?? 0, selected: selected.map(({ program, routine, keep }) => ({ program: program.name, routine: routine.name, rungs: keep.map((r) => r.number) })) }, null, 2));
  return failures.length === 0 ? 0 : 1;
}

function attachFailureLogging(engine) {
  const failures = [];
  const minorFaults = [];
  for (const name of ["instruction:error", "fb:error", "fault:raise"]) {
    engine.debugger.on(name, (event) => {
      const fault = event.payload;
      const isMinorFault = name === "fault:raise" && fault?.severity === "minor";
      if (isMinorFault) minorFaults.push(event);
      else failures.push(event);
      const instruction = event.payload?.instruction;
      console.error(
        JSON.stringify({
          event: name,
          message: fault?.message ?? fault?.error?.message,
          metadata: fault?.metadata,
          instruction: instruction && { id: instruction.id, opcode: instruction.opcode, args: instruction.args, source: instruction.source },
          stack: event.stack?.map((f) => ({ kind: f.kind, name: f.name, id: f.id })),
        }, null, 2),
      );
    });
  }
  failures.minorFaults = minorFaults;
  return failures;
}
`; }
