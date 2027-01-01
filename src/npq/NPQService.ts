/**
 * NPQ Service
 *
 * Orchestrates NPQ security validation workflow including
 * running checks, displaying results, and handling user confirmation.
 *
 * @module npq/NPQService
 */
import type { PackageSelection } from "../ncu";
import type { IExecutionContext } from "../context/IExecutionContext";
import { logger } from "../logger";
import { NPQRunner } from "./NPQRunner";
import { findOsvGap } from "./osv";
import { NPQConfirmation } from "./NPQConfirmation";

export interface NPQValidationResult {
  confirmed: boolean;
  npqPassed: boolean;
}

/**
 * Service for orchestrating NPQ security validation workflow.
 *
 * Combines NPQ command execution with user interaction and logging.
 */
export class NPQService {
  private readonly context: IExecutionContext;
  private runner: NPQRunner;
  private confirmation: NPQConfirmation;

  /**
   * Creates a new NPQService instance.
   *
   * @param context - Workflow context for accessing configuration and dependencies
   */
  constructor(context: IExecutionContext) {
    this.context = context;
    this.runner = new NPQRunner();
    this.confirmation = new NPQConfirmation();
  }

  /**
   * Runs NPQ security check and displays the result
   *
   * @param packageSpec - Package specification (e.g., "chalk@5.0.0")
   * @returns True if NPQ check passed, false if failed
   */
  async runSecurityCheck(packageSpec: string): Promise<boolean> {
    this.confirmation.showCheckStarted(packageSpec);

    // Print captured issue lines to the terminal to replicate the stdio:inherit behaviour.
    // A check that could not run counts as failed, so the user still decides per package.
    let passed = false;
    try {
      const result = this.runner.checkCapturingOutput(packageSpec);
      const gap = await findOsvGap(packageSpec, result.outputLines);
      [...result.outputLines, ...gap ? [gap] : []].forEach((line) => console.log("  " + line));
      passed = result.passed && !gap;
    } catch (err) {
      logger.error(err instanceof Error ? err.message : String(err));
    }

    this.confirmation.displayResult(packageSpec, passed);
    return passed;
  }

  /**
   * Validates and confirms a single package
   *
   * @param name - Package name
   * @param version - Package version
   * @returns Result with whether the user confirmed and whether NPQ actually passed
   */
  async validateAndConfirm(name: string, version: string): Promise<NPQValidationResult> {
    const packageSpec = `${name}@${version}`;

    this.confirmation.showPackageHeader(packageSpec);

    const npqPassed = await this.runSecurityCheck(packageSpec);
    const confirmed = await this.confirmation.confirm(packageSpec, npqPassed);
    return { confirmed, npqPassed };
  }

  /**
   * Processes user-selected packages through the security validation pipeline
   *
   * For each selected package:
   * 1. Runs NPQ security validation (dry-run)
   * 2. Shows NPQ result (pass/fail)
   * 3. Asks user to confirm installation (default: false for safety)
   * 4. Adds to installation list if user confirms
   *
   * @param selected - Array of user-selected packages from interactive prompt
   * @returns Array of packages that user confirmed for installation
   */
  async processSelection(selected: PackageSelection[]): Promise<PackageSelection[]> {
    const packagesToInstall: PackageSelection[] = [];

    for (const { name, version } of selected) {
      const { confirmed } = await this.validateAndConfirm(name, version);
      if (confirmed) {
        packagesToInstall.push({ name, version });
      }
    }

    return packagesToInstall;
  }
}
