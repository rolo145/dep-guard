/**
 * SCFW Runner
 *
 * Handles execution of scfw (Supply Chain Firewall) commands.
 * Installs packages with security flags and time-based restrictions.
 *
 * Security measures:
 * - --save-exact: Locks to exact versions (no range operators)
 * - --ignore-scripts: Prevents malicious install scripts
 * - --before flag: Only installs if package existed N days ago
 *
 * @module install/scfw/SCFWRunner
 * @see https://github.com/DataDog/supply-chain-firewall
 */
import type { IExecutionContext } from "../../context/IExecutionContext";
import { runWithOutput } from "../../utils/command";
import { ERROR_ON_BLOCK, requireWorkingScfw, saysNotInstalled } from "./blocking";
import { ArgumentValidator } from "../../args/ArgumentValidator";
import { markInstallStarted } from "../../errors";
import { getSourceLimits } from "../../utils/npm";
import { withoutControl } from "../../utils/text";

export interface SCFWInstallResult {
  packageSpecs: string[];
  success: boolean;
}

/**
 * Runner for SCFW command execution.
 *
 * Handles the low-level execution of scfw commands and returns
 * structured results.
 */
export class SCFWRunner {
  private readonly context: IExecutionContext;

  /**
   * Creates a new SCFWRunner instance.
   *
   * @param context - Workflow context for accessing configuration
   */
  constructor(context: IExecutionContext) {
    this.context = context;
  }

  /**
   * Builds scfw install command arguments with security flags
   *
   * @param packageSpecs - Array of package specs (e.g., ["chalk@5.0.0"])
   * @param saveDev - Dev dependency or not; left out, a package stays where it is
   * @param before - Newest publish date to accept, instead of the safety buffer's
   * @returns Array of command arguments for scfw
   */
  private buildInstallArgs(packageSpecs: string[], saveDev?: boolean, before: string = this.context.cutoffIso): string[] {
    const args = [
      "run",
      ERROR_ON_BLOCK,
      "npm",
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
   * Installs packages using scfw with security flags
   *
   * @param packageSpecs - Array of package specs (e.g., ["chalk@5.0.0"])
   * @param saveDev - Dev dependency or not; left out, a package stays where it is
   * @param before - Newest publish date to accept, instead of the safety buffer's
   * @returns Result object with success status
   * @throws PrerequisiteError when scfw would not install anything
   */
  install(packageSpecs: string[], saveDev?: boolean, before?: string): SCFWInstallResult {
    // Defense in depth: specs become command-line arguments (through cmd.exe on Windows),
    // so refuse anything that isn't a plain npm package name with an exact version
    packageSpecs.forEach((spec) => ArgumentValidator.validatePackageName(spec));

    requireWorkingScfw();

    const args = this.buildInstallArgs(packageSpecs, saveDev, before);
    markInstallStarted();
    const { success, output } = runWithOutput("scfw", args);

    // Not only the exit code: some ways of not installing still end with 0
    const blocked = saysNotInstalled(output);

    if (output) console.log(withoutControl(output));

    return {
      packageSpecs,
      success: success && !blocked,
    };
  }

  /**
   * Installs a single package using scfw
   *
   * @param packageSpec - Package spec (e.g., "chalk@5.0.0")
   * @param saveDev - Dev dependency or not; left out, a package stays where it is
   * @param before - Newest publish date to accept, instead of the safety buffer's
   * @returns Result object with success status
   */
  installSingle(packageSpec: string, saveDev?: boolean, before?: string): SCFWInstallResult {
    return this.install([packageSpec], saveDev, before);
  }
}
