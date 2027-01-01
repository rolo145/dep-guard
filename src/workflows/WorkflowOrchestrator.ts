import type { IExecutionContext } from "../context/IExecutionContext";
import type { WorkflowOptions, WorkflowResult, WorkflowStats, WorkflowStepDef } from "./types";
import type { IWorkflowStep, StepContext, StepResult, WorkflowServices, StepData } from "./steps";
import type { PackageSelection, VersionBumpType, PackageUpdate, GroupedUpdates } from "../ncu/types";
import type { OrganizeUpdatesOutput } from "./steps/OrganizeUpdatesStep";
import { ExecutionContextFactory } from "../context/ExecutionContextFactory";
import { NCUService } from "../ncu";
import { NPQService } from "../npq";
import { InstallService } from "../install";
import { QualityService } from "../quality";
import { VersionAnalyzer } from "../ncu/VersionAnalyzer";
import { VersionFormatter } from "../ncu/VersionFormatter";
import { logger } from "../logger";
import { writeJson } from "../utils/stdout";
import { plain } from "../utils/text";
import { isUserCancellation, logCancellation } from "../errors";
import chalk from "chalk";
import { ResultFactory } from "./ResultFactory";
import {
  CheckUpdatesStep,
  SafetyBufferStep,
  OrganizeUpdatesStep,
  SelectPackagesStep,
  SecurityValidationStep,
  InstallPackagesStep,
  ReinstallDependenciesStep,
  QualityChecksStep,
  BuildVerificationStep,
} from "./steps";

export class WorkflowOrchestrator {
  private readonly options: WorkflowOptions;
  private readonly context: IExecutionContext;
  private readonly services: WorkflowServices;
  private readonly stats: WorkflowStats;
  private readonly startTime: number;

  constructor(options: WorkflowOptions) {
    this.options = options;
    this.startTime = Date.now();

    // Create workflow context using factory (enables DI and testing)
    this.context = ExecutionContextFactory.create({
      days: options.days,
      scripts: options.scripts,
    });

    // Create all services
    this.services = this.createServices();

    // Initialize stats
    this.stats = this.initializeStats();
  }

  async execute(): Promise<WorkflowResult> {
    try {
      return await this.runSteps();
    } catch (error) {
      return this.handleUserCancellation(error);
    }
  }

  private async runSteps(): Promise<WorkflowResult> {
    const stepContext = this.createStepContext();

    // Define step pipeline
    const steps: IWorkflowStep[] = [
      new CheckUpdatesStep(),
      new SafetyBufferStep(),
      new OrganizeUpdatesStep(),
      new SelectPackagesStep(),
      new SecurityValidationStep(),
      new InstallPackagesStep(),
      new ReinstallDependenciesStep(),
      new QualityChecksStep(),
      new BuildVerificationStep(),
    ];

    // Execute steps in sequence with typed step data
    let currentStepData: StepData = { step: "init", data: undefined };

    for (const step of steps) {
      this.logStep(step.stepDef);

      const result: StepResult = await step.execute(currentStepData.data, stepContext);

      if (!result.continue) {
        return this.createEarlyExitResult(result.exitReason!);
      }

      // Use stepData if provided, otherwise wrap raw data
      currentStepData = result.stepData ?? { step: "init", data: result.data as undefined };

      // Intercept workflow if in dry-run mode after organizing updates
      if (this.options.dryRun && step instanceof OrganizeUpdatesStep) {
        return this.createDryRunResult(currentStepData.data as OrganizeUpdatesOutput);
      }
    }

    // All steps completed successfully
    return this.createSuccessResult(currentStepData.data as PackageSelection[]);
  }

  private handleUserCancellation(error: unknown): WorkflowResult {
    if (isUserCancellation(error)) {
      logCancellation();
      return this.createCancellationResult();
    }

    // Re-throw unexpected errors
    throw error;
  }

  private createServices(): WorkflowServices {
    return {
      ncu: new NCUService(this.context),
      npq: new NPQService(this.context),
      install: new InstallService(this.context, this.options.useNpmFallback ?? false),
      quality: new QualityService(this.context),
    };
  }

  private initializeStats(): WorkflowStats {
    return {
      packagesFound: 0,
      packagesAfterFilter: 0,
      packagesSelected: 0,
      packagesInstalled: 0,
      packagesSkipped: 0,
      durationMs: 0,
    };
  }

  private createStepContext(): StepContext {
    return {
      workflow: this.context,
      services: this.services,
      stats: this.stats,
      days: this.options.days,
    };
  }

  private logStep(stepDef: WorkflowStepDef): void {
    logger.step(stepDef.num, stepDef.total, stepDef.label);
  }

  private createEarlyExitResult(reason: WorkflowResult["reason"]): WorkflowResult {
    if (this.options.dryRun && this.options.json) this.writeDryRunJson({ patch: [], minor: [], major: [] });
    this.stats.durationMs = Date.now() - this.startTime;
    return ResultFactory.earlyExit(reason, this.stats);
  }

  private createCancellationResult(): WorkflowResult {
    this.stats.durationMs = Date.now() - this.startTime;
    return ResultFactory.cancelled(this.stats);
  }

  private createSuccessResult(packagesToInstall: PackageSelection[]): WorkflowResult {
    this.stats.durationMs = Date.now() - this.startTime;
    this.stats.packagesInstalled = packagesToInstall.length;
    this.stats.packagesSkipped = this.stats.packagesSelected - packagesToInstall.length;

    logger.summaryTable("UPDATE COMPLETE", {
      "Packages updated": this.stats.packagesInstalled,
      "Packages skipped": this.stats.packagesSkipped,
      "Time taken": `${(this.stats.durationMs / 1000).toFixed(1)}s`,
    });

    return ResultFactory.success("completed", this.stats);
  }

  private createDryRunResult(organizedData: OrganizeUpdatesOutput): WorkflowResult {
    this.stats.durationMs = Date.now() - this.startTime;

    const { grouped } = organizedData;

    if (this.options.json) {
      this.writeDryRunJson(grouped);
    } else {
      this.displayDryRunUpdates(grouped);
    }

    return ResultFactory.success("completed", this.stats);
  }

  private writeDryRunJson(grouped: GroupedUpdates): void {
    const updates = (["patch", "minor", "major"] as const).flatMap((type) =>
      grouped[type].map((p) => ({ package: p.name, current: p.currentVersion, latest: p.newVersion, type })));
    writeJson({ updates, safetyBufferDays: this.options.days, filteredCount: updates.length, notChecked: this.services.ncu.notChecked });
  }

  private displayDryRunUpdates(grouped: GroupedUpdates): void {
    logger.newLine();
    logger.header("Available Updates", "📋");
    logger.newLine();

    const totalUpdates = grouped.major.length + grouped.minor.length + grouped.patch.length;

    if (totalUpdates === 0) {
      logger.info("No updates available");
      return;
    }

    // Display each group
    this.displayUpdateGroup("Patch Updates", grouped.patch, "patch", chalk.green);
    this.displayUpdateGroup("Minor Updates", grouped.minor, "minor", chalk.blue);
    this.displayUpdateGroup("Major Updates", grouped.major, "major", chalk.red);

    // Summary
    logger.newLine();
    logger.summaryTable("UPDATE SUMMARY", {
      "Total updates available": totalUpdates,
      "Patch updates": grouped.patch.length,
      "Minor updates": grouped.minor.length,
      "Major updates": grouped.major.length,
      "Safety buffer applied": `${this.options.days} days`,
    });

    logger.info("Run 'dep-guard update' without --dry-run to install these updates");
  }

  private displayUpdateGroup(
    title: string,
    packages: PackageUpdate[],
    bumpType: VersionBumpType,
    colorFn: (text: string) => string
  ): void {
    if (packages.length === 0) {
      return;
    }

    logger.newLine();
    logger.info(colorFn(`${title} (${packages.length})`));
    logger.divider();

    const maxNameLength = VersionAnalyzer.getMaxPackageNameLength({
      major: bumpType === "major" ? packages : [],
      minor: bumpType === "minor" ? packages : [],
      patch: bumpType === "patch" ? packages : [],
    });

    packages.forEach((pkg) => {
      const padding = " ".repeat(maxNameLength - pkg.name.length + 2);
      const versionDisplay = VersionFormatter.formatWithHighlight(
        plain(pkg.currentVersion),
        plain(pkg.newVersion),
        bumpType
      );
      console.log(`  ${plain(pkg.name)}${padding}${versionDisplay}`);
    });
  }
}
