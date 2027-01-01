/**
 * NPM Install Runner
 *
 * Handles execution of npm install commands as a fallback when scfw is not available.
 * Installs packages with security flags and time-based restrictions.
 *
 * Security measures:
 * - --save-exact: Locks to exact versions (no range operators)
 * - --ignore-scripts: Prevents malicious install scripts
 * - --before flag: Only installs if package existed N days ago
 *
 * @module install/npm/NpmInstallRunner
 */
import type { IExecutionContext } from "../../context/IExecutionContext";
import { tryRunCommand } from "../../utils/command";
import { ArgumentValidator } from "../../args/ArgumentValidator";
import { markInstallStarted } from "../../errors";
import { getSourceLimits } from "../../utils/npm";

export interface NpmInstallResult {
  packageSpecs: string[];
  success: boolean;
}

/**
 * Runner for npm install command execution (fallback mode).
 *
 * Handles the low-level execution of npm install commands and returns
 * structured results.
 */
export class NpmInstallRunner {
  private readonly context: IExecutionContext;

  /**
   * Creates a new NpmInstallRunner instance.
   *
   * @param context - Workflow context for accessing configuration
   */
  constructor(context: IExecutionContext) {
    this.context = context;
  }

  /**
   * Builds npm install command arguments with security flags
   *
   * @param packageSpecs - Array of package specs (e.g., ["chalk@5.0.0"])
   * @param saveDev - Dev dependency or not; left out, a package stays where it is
   * @param before - Newest publish date to accept, instead of the safety buffer's
   * @returns Array of command arguments for npm
   */
  private buildInstallArgs(packageSpecs: string[], saveDev?: boolean, before: string = this.context.cutoffIso): string[] {
    const args = [
      "install",
      ...packageSpecs,
      "--save-exact",
      "--ignore-scripts",
      "--before",
      before,
      ...getSourceLimits(),
    ];

    // Without either npm leaves a package where package.json has it
    if (saveDev !== undefined) {
      args.push(saveDev ? "--save-dev" : "--save-prod");
    }

    return args;
  }

  /**
   * Installs packages using npm with security flags
   *
   * @param packageSpecs - Array of package specs (e.g., ["chalk@5.0.0"])
   * @param saveDev - Dev dependency or not; left out, a package stays where it is
   * @param before - Newest publish date to accept, instead of the safety buffer's
   * @returns Result object with success status
   */
  install(packageSpecs: string[], saveDev?: boolean, before?: string): NpmInstallResult {
    // Defense in depth: specs become command-line arguments (through cmd.exe on Windows),
    // so refuse anything that isn't a plain npm package name with an exact version
    packageSpecs.forEach((spec) => ArgumentValidator.validatePackageName(spec));

    const args = this.buildInstallArgs(packageSpecs, saveDev, before);
    markInstallStarted();
    const success = tryRunCommand("npm", args);

    return {
      packageSpecs,
      success,
    };
  }

  /**
   * Installs a single package using npm
   *
   * @param packageSpec - Package spec (e.g., "chalk@5.0.0")
   * @param saveDev - Dev dependency or not; left out, a package stays where it is
   * @param before - Newest publish date to accept, instead of the safety buffer's
   * @returns Result object with success status
   */
  installSingle(packageSpec: string, saveDev?: boolean, before?: string): NpmInstallResult {
    return this.install([packageSpec], saveDev, before);
  }
}
