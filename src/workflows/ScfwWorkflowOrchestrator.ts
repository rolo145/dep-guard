/**
 * SCFW Workflow Orchestrator
 *
 * Standalone orchestrator for the `dep-guard scfw <package@version...>` subcommand.
 * Installs one or more packages via the Supply Chain Firewall (or npm fallback),
 * and outputs either a human-readable summary or structured JSON.
 *
 * @module workflows/ScfwWorkflowOrchestrator
 */
import { PrerequisiteError } from "../errors";
import { ScfwCoverageService } from "../install/scfw/ScfwCoverageService";
import type { ScriptOptions } from "../args/types";
import { ArgumentValidator } from "../args/ArgumentValidator";
import { ExecutionContextFactory } from "../context/ExecutionContextFactory";
import { SCFWRunner } from "../install/scfw/SCFWRunner";
import { NpmInstallRunner } from "../install/npm/NpmInstallRunner";
import { logger } from "../logger";
import { writeJson } from "../utils/stdout";
import chalk from "chalk";

export interface ScfwWorkflowOptions {
  /** Install also what scfw can't check */
  allowUnchecked?: boolean;
  /** Package specifications to install, e.g. ["lodash@4.17.21", "chalk@5.0.0"] */
  packageSpecs: string[];
  /** Use npm install instead of scfw */
  useNpmFallback: boolean;
  /** Safety buffer in days */
  days: number;
  /** Script options (needed for execution context) */
  scripts: ScriptOptions;
  /** Output as JSON instead of human-readable */
  json: boolean;
}

export interface ScfwJsonOutput {
  success: boolean;
  packages: string[];
  error: string | null;
  /** Why scfw could not check it; only when --allow-unchecked let it through, or npm did it without scfw */
  unchecked: string | null;
}

export interface ScfwWorkflowResult {
  exitCode: 0 | 1;
}

/**
 * Orchestrates the `dep-guard scfw` subcommand.
 */
export class ScfwWorkflowOrchestrator {
  private readonly options: ScfwWorkflowOptions;

  constructor(options: ScfwWorkflowOptions) {
    this.options = options;
  }

  private findSpecError(spec: string): string | null {
    try {
      const { name, version } = ArgumentValidator.validatePackageName(spec);
      return version ? null : `"${spec}" must include a version (e.g., ${name}@1.2.3)`;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }

  async execute(): Promise<ScfwWorkflowResult> {
    const { packageSpecs, useNpmFallback, days, scripts, json } = this.options;

    if (packageSpecs.length === 0) {
      if (json) {
        const output: ScfwJsonOutput = { success: false, packages: [], error: "No packages specified", unchecked: null };
        writeJson(output);
      } else {
        logger.error("No packages specified");
        logger.info("Usage: dep-guard scfw <package@version> [package@version...]");
      }
      return { exitCode: 1 };
    }

    for (const spec of packageSpecs) {
      const error = this.findSpecError(spec);
      if (error) {
        if (json) {
          const output: ScfwJsonOutput = { success: false, packages: [], error, unchecked: null };
          writeJson(output);
        } else {
          logger.error(error);
          logger.info("Usage: dep-guard scfw <package@version> [package@version...]");
        }
        return { exitCode: 1 };
      }
    }

    const context = ExecutionContextFactory.create({ days, scripts });

    let success: boolean;
    let errorMessage: string | null = null;
    let unchecked: string | null = useNpmFallback ? "scfw is not installed" : null;

    try {
      if (useNpmFallback) {
        const runner = new NpmInstallRunner(context);
        const result = runner.install(packageSpecs);
        success = result.success;
      } else {
        const coverage = new ScfwCoverageService(context);
        unchecked = await coverage.findGap(packageSpecs);
        if (unchecked) {
          coverage.showGap(unchecked);
          if (!this.options.allowUnchecked) throw new PrerequisiteError(`scfw can't check this, nothing was installed: ${unchecked}. Use --allow-unchecked to install it anyway`);
        }
        const runner = new SCFWRunner(context);
        const result = runner.install(packageSpecs);
        success = result.success;
      }
    } catch (err) {
      success = false;
      errorMessage = err instanceof Error ? err.message : String(err);
    }

    if (json) {
      const output: ScfwJsonOutput = {
        success,
        packages: packageSpecs,
        error: success ? null : (errorMessage ?? "Installation failed"),
        unchecked,
      };
      writeJson(output);
      return { exitCode: success ? 0 : 1 };
    }

    // Human-readable output
    if (success) {
      logger.success(
        `Installed ${packageSpecs.map((p) => chalk.bold(p)).join(", ")}`
      );
    } else {
      logger.error(
        `Installation failed for ${packageSpecs.map((p) => chalk.bold(p)).join(", ")}`
      );
      if (errorMessage) {
        logger.info(errorMessage);
      }
    }

    return { exitCode: success ? 0 : 1 };
  }
}
