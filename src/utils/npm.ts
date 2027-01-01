/**
 * npm
 *
 * Questions to npm itself, answered on stdout.
 *
 * @module utils/npm
 */
import spawn from "cross-spawn";

/**
 * Asks npm something
 *
 * Its warnings are left out. One comes for every setting in .npmrc it doesn't know, and is not a part of the answer.
 *
 * @returns Null when npm fails
 */
export function askNpm(args: string[]): string | null {
  const { error, status, stdout } = spawn.sync("npm", args, { stdio: ["ignore", "pipe", "ignore"], encoding: "utf-8" });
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
