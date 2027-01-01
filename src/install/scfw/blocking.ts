/**
 * Whether scfw really installs, and how it says that it did not.
 *
 * scfw exits 0 in several cases where it installed nothing: after a block, unless it is asked not to; for an npm it
 * does not support; and before 2.2.0 for `--error-on-block` itself, which it answers with its help.
 *
 * @module install/scfw/blocking
 */
import { runWithOutput } from "../../utils/command";
import { PrerequisiteError } from "../../errors";

/** Since scfw 2.2.0 */
export const ERROR_ON_BLOCK = "--error-on-block";

const NOT_INSTALLED = /installation request was (?:aborted|blocked)|--allow-unsupported/;

export function saysNotInstalled(output: string): boolean {
  return NOT_INSTALLED.test(output);
}

/** What scfw prints at the end of a dry run it understood and could check */
const READY = "Dry-run: exiting without running command.";

/**
 * Asks scfw for a dry run of an install with the same options. `--version` keeps npm from looking anything up.
 *
 * @throws PrerequisiteError when a real install would end without installing, though with exit code 0
 */
export function requireWorkingScfw(): void {
  const { output } = runWithOutput("scfw", ["run", "--dry-run", ERROR_ON_BLOCK, "npm", "install", "--version"]);
  if (output.includes(READY)) return;

  const reason = output.split("\n").find((line) => /\bERROR\b/.test(line))?.trim();
  throw new PrerequisiteError(
    `scfw can't check this install, nothing was installed. dep-guard needs scfw 2.2.0 or newer and an npm it supports${reason ? ` (${reason})` : ""}`
  );
}
