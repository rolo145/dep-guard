/**
 * NPQ Runner
 *
 * Handles execution of NPQ (npm package quality) commands.
 * Runs security checks in dry-run mode to validate packages
 * before installation.
 *
 * @module npq/NPQRunner
 * @see https://github.com/lirantal/npq
 */
import { runWithOutput } from "../utils/command";
import { findBundledNpq } from "./bundledNpq";

/** How many lines of NPQ's output to quote when it fails */
const MAX_FAILURE_LINES = 5;

export interface NPQCheckResultWithOutput {
  packageSpec: string;
  passed: boolean;
  /** Issues reported by NPQ, including checks it could not evaluate */
  outputLines: string[];
}

/**
 * Runner for NPQ command execution.
 *
 * Handles the low-level execution of NPQ commands and returns
 * structured results.
 */
export class NPQRunner {
  /**
   * Runs NPQ security check and captures its output for programmatic use.
   *
   * Unlike check(), this method captures stdout/stderr instead of
   * inheriting the parent process streams. Use this for JSON output mode
   * or when you need to inspect NPQ's messages (e.g. for allowlist matching).
   *
   * @param packageSpec - Package specification (e.g., "chalk@5.0.0")
   * @returns Result with pass/fail status and captured output lines
   * @throws If NPQ fails before finishing its report, so an unfinished check never counts as passed
   */
  checkCapturingOutput(packageSpec: string): NPQCheckResultWithOutput {
    const { success, output } = runWithOutput(process.execPath, [findBundledNpq(), "install", packageSpec, "--dry-run"]);
    const lines = output
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    // Issue lines start with "ERROR: " or "WARNING: ". Strip that prefix so messages are
    // clean for allowlist matching. "NOT EVALUATED: " marks a check NPQ had to skip; it keeps
    // its prefix, so an allowlist entry for a finding cannot match a skipped check.
    const outputLines = lines
      .filter((l) => /^(?:ERROR|WARNING|NOT EVALUATED): /.test(l))
      .map((l) => l.replace(/^(?:ERROR|WARNING): /, ""));

    // The exit code alone doesn't tell issues from a crash: in --dry-run mode older NPQ
    // versions exit 0 even with issues, newer ones exit 1. A non-zero exit is only expected
    // after a finished report, which lists issues and ends with a summary.
    const reportFinished = outputLines.length > 0 && lines.includes("Summary:");
    if (!success && !reportFinished) {
      const reason = lines.slice(0, MAX_FAILURE_LINES).join("; ") || "no output";
      throw new Error(`NPQ did not complete the check of ${packageSpec}: ${reason}`);
    }

    return {
      packageSpec,
      passed: outputLines.length === 0,
      outputLines,
    };
  }
}
