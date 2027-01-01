/**
 * Who may write to stdout.
 *
 * With `--json` stdout carries the JSON and nothing else, so it can be piped into a parser. Everything written for
 * people, and the output of the commands dep-guard runs, goes to stderr then.
 *
 * @module utils/stdout
 */
import type { StdioOptions } from "child_process";

const STDERR = 2;

let isReserved = false;

/** Keeps stdout for JSON until the process ends. */
export function reserveStdoutForJson(): void {
  isReserved = true;
  console.log = console.error;
  console.info = console.error;
}

export const isStdoutReserved = (): boolean => isReserved;

/** Where a command that people watch writes to. */
export function childStdio(): StdioOptions {
  return isReserved ? ["inherit", STDERR, "inherit"] : "inherit";
}

/** Writes the one JSON answer of a run. */
export function writeJson(value: unknown): void {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}
