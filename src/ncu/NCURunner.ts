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
   * @param isOwn - Whether a dependency comes from the registry under its own name; others are not asked about, because
   * npm-check-updates would run git in the project for them
   * @returns The updates, and which packages were answered: npm-check-updates leaves out a package it got an error for
   * the same way as one that is up to date
   */
  async loadUpdates(isOwn: (name: string) => boolean): Promise<NCUResult> {
    const answered = new Set<string>();
    const updates = await ncuRun({
      packageFile: "package.json",
      upgrade: false,
      jsonUpgraded: true,
      // Not guessed from the lockfile: yarn and pnpm have settings of their own in the project
      packageManager: "npm",
      // Without these it would look at packageManager too, which can name a git address
      dep: ["prod", "dev", "optional"],
      filter: (name) => isOwn(name),
      // Called for every package with a version, also when there is nothing to update
      filterResults: (name) => {
        answered.add(name);
        return true;
      },
    });

    return { updates: (updates ?? {}) as Record<string, string>, answered };
  }
}
