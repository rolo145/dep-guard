/**
 * The npq that dep-guard depends on.
 *
 * A global install links only dep-guard's own command, so `npq` on PATH is missing, or is another version than the one
 * dep-guard was released with.
 *
 * @module npq/bundledNpq
 */
import fs from "fs";
import { createRequire } from "module";
import path from "path";

/**
 * Finds the script behind the `npq` command
 *
 * @returns Absolute path, to be run with node
 * @throws If npq is not installed next to dep-guard
 */
export function findBundledNpq(): string {
  const packageJson = createRequire(import.meta.url).resolve("npq/package.json");
  const { bin } = JSON.parse(fs.readFileSync(packageJson, "utf8")) as { bin: Record<string, string> };
  return path.join(path.dirname(packageJson), bin.npq);
}
