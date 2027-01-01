/**
 * npm
 *
 * Questions to npm itself, answered on stdout.
 *
 * @module utils/npm
 */
import spawn from "cross-spawn";
import { findProgram, getSafeEnv } from "./programs";

/**
 * Asks npm something
 *
 * Its warnings are left out. One comes for every setting in .npmrc it doesn't know, and is not a part of the answer.
 *
 * @returns Null when npm fails
 */
export function askNpm(args: string[]): string | null {
  const npm = findProgram("npm");
  if (!npm) return null;
  const { error, status, stdout } = spawn.sync(npm, args, { stdio: ["ignore", "pipe", "ignore"], encoding: "utf-8", env: getSafeEnv() });
  return error || status !== 0 ? null : String(stdout).trim();
}

/**
 * Checks if any of the settings differs from what npm has by itself
 *
 * @returns True also when npm doesn't say
 */
export function hasNpmSetting(names: string[]): boolean {
  const answer = askNpm(["config", "get", ...names]);
  if (answer === null) return true;
  // For one name npm gives only the value
  const values = names.length === 1 ? [answer] : answer.split("\n").map((line) => line.slice(line.indexOf("=") + 1));
  return values.some((value) => !["null", "false", "undefined", ""].includes(value.trim()));
}

let areOtherSourcesAllowed = false;

/**
 * Remembers that the user said Yes to what comes from elsewhere than the registry
 */
export function allowOtherSources(): void {
  areOtherSourcesAllowed = true;
}

/**
 * Options that make npm refuse packages from git and other addresses that only a dependency asks for. Nobody was asked
 * about those: they are neither in package.json nor in the lockfile. Older npm doesn't know them and only warns.
 */
export function getSourceLimits(): string[] {
  return areOtherSourcesAllowed ? [] : ["--allow-git=root", "--allow-remote=root"];
}
