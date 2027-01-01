/**
 * Command Execution Utilities
 *
 * Provides utilities for executing external commands.
 *
 * @module utils/command
 */
import { type SpawnSyncOptions } from "child_process";
import { isAbsolute } from "path";
import spawn from "cross-spawn";
import { findProgram, getSafeEnv } from "./programs";
import { childStdio } from "./stdout";

/**
 * Standard spawn options for child processes.
 *
 * Note: commands are spawned via cross-spawn, which resolves platform-specific
 * launchers (e.g. `npm.cmd` on Windows) without a shell. This keeps argument
 * passing literal and injection-safe across platforms — do not add `shell: true`.
 */
const spawnOptions = (): SpawnSyncOptions => ({ stdio: childStdio() });

/** An absolute path, so nothing else is found under the name. */
function locate(cmd: string): string {
  const found = isAbsolute(cmd) ? cmd : findProgram(cmd);
  if (!found) throw new Error(`Failed to spawn "${cmd}": it was not found on PATH outside the project`);
  return found;
}

/**
 * Runs a command synchronously and returns success/failure (doesn't exit on failure)
 * @param cmd - command to execute
 * @param args - command arguments
 * @param options - spawn options (defaults to showing the command's output)
 * @returns true if command succeeded (exit code 0), false otherwise
 */
export function tryRunCommand(
  cmd: string,
  args: string[],
  options: SpawnSyncOptions = spawnOptions(),
): boolean {
  const result = spawn.sync(locate(cmd), args, { env: getSafeEnv(), ...options });
  if (result.error) {
    throw new Error(`Failed to spawn "${cmd}": ${result.error.message}`);
  }
  return result.status === 0;
}

/**
 * Runs a command synchronously and captures its output
 * @param cmd - command to execute
 * @param args - command arguments
 * @returns success status and captured stdout+stderr text
 */
export function runWithOutput(cmd: string, args: string[]): { success: boolean; output: string; stdout?: string } {
  const result = spawn.sync(locate(cmd), args, { stdio: "pipe", encoding: "utf-8", env: getSafeEnv() });

  if (result.error) {
    throw new Error(`Failed to spawn "${cmd}": ${result.error.message}`);
  }

  const stdout = (result.stdout as string) || "";
  const stderr = (result.stderr as string) || "";
  const output = [stdout, stderr].filter(Boolean).join("\n").trim();
  return {
    success: result.status === 0,
    output,
    stdout,
  };
}
