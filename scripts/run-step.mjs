#!/usr/bin/env node
// Runs one step of the PR checks and, when it fails, keeps what it printed for
// the review comment (scripts/pr-report.mjs). The output passes through
// unchanged and so does the exit code.
//
//   node scripts/run-step.mjs <name> <failures.json> <command> [args…]

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

const MAX_LINES = 60;

/** The part of a failed step's output worth reading: the failing tests of a TAP run, else its last lines. */
export function excerpt(output) {
  const lines = stripVTControlCharacters(output).split(/\r?\n/);
  const failed = [];
  for (let i = 0; i < lines.length; i++) {
    const start = /^( *)not ok \d+/.exec(lines[i]);
    if (!start) continue;
    failed.push(lines[i]);
    if (lines[i + 1]?.trim() !== "---") continue;
    const end = `${start[1]}  ...`;
    let stack = false;
    for (i++; i < lines.length && lines[i] !== end; i++) {
      const key = /^ *(\w+):/.exec(lines[i])?.[1];
      if (key === "stack") stack = true;
      if (!stack && !["duration_ms", "type", "failureType", "code", "name"].includes(key) && lines[i].trim() !== "---") failed.push(lines[i]);
    }
  }
  if (failed.length) return failed.slice(0, MAX_LINES).join("\n");
  return lines.join("\n").trimEnd().split("\n").slice(-MAX_LINES).join("\n");
}

function main() {
  const [name, out, command, ...args] = process.argv.slice(2);
  if (!command) {
    console.error("Usage: run-step.mjs <name> <failures.json> <command> [args…]");
    process.exit(2);
  }
  const child = spawn(command, args, { stdio: ["inherit", "pipe", "pipe"] });
  const chunks = [];
  child.stdout.on("data", (chunk) => { chunks.push(chunk); process.stdout.write(chunk); });
  child.stderr.on("data", (chunk) => { chunks.push(chunk); process.stderr.write(chunk); });
  const finish = (code, text) => {
    if (code !== 0) {
      const failures = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : [];
      failures.push({ step: name, output: excerpt(text) });
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, `${JSON.stringify(failures, null, 2)}\n`);
    }
    process.exitCode = code;
  };
  child.on("error", (error) => { console.error(error.message); finish(1, error.message); });
  child.on("close", (code) => { if (process.exitCode === undefined) finish(code ?? 1, Buffer.concat(chunks).toString("utf8")); });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
