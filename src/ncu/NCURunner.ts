/**
 * NCU Runner
 *
 * Handles execution of npm-check-updates.
 *
 * @module ncu/NCURunner
 */
import { run as ncuRun } from "npm-check-updates";

export interface NCUResult {
  /** Package name -> latest version, for what can be updated */
  updates: Record<string, string>;
  /** Every package the registry gave a version of */
  answered: Set<string>;
}

/**
 * Runner for npm-check-updates execution.
 */
export class NCURunner {
  /**
   * Loads available package updates without modifying package.json
   *
   * @returns The updates, and which packages were answered: npm-check-updates leaves out a package it got an error for
   * the same way as one that is up to date
   */
  async loadUpdates(): Promise<NCUResult> {
    const answered = new Set<string>();
    const updates = await ncuRun({
      packageFile: "package.json",
      upgrade: false,
      jsonUpgraded: true,
      // Called for every package with a version, also when there is nothing to update
      filterResults: (name) => {
        answered.add(name);
        return true;
      },
    });

    return { updates: (updates ?? {}) as Record<string, string>, answered };
  }
}
