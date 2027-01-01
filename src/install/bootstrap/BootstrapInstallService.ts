/**
 * Bootstrap Install Service
 *
 * Orchestrates fresh install workflow including user confirmation,
 * command execution, and result display.
 *
 * @module install/bootstrap/BootstrapInstallService
 */
import { BootstrapInstallRunner } from "./BootstrapInstallRunner";
import { BootstrapInstallConfirmation } from "./BootstrapInstallConfirmation";
import { LockfileAgeService } from "./LockfileAgeService";
import type { IExecutionContext } from "../../context/IExecutionContext";
import { InstallationFailureError } from "../../errors";
import type { ServiceResult } from "../../types/ServiceResult";

/**
 * Service for orchestrating fresh install workflow from package.json.
 *
 * Runs `npm install` (or `scfw run npm install`) with no package arguments
 * to install all dependencies and regenerate package-lock.json.
 */
export class BootstrapInstallService {
  private readonly runner: BootstrapInstallRunner;
  private readonly confirmation: BootstrapInstallConfirmation;
  private readonly ages: LockfileAgeService;

  constructor(context: IExecutionContext, useNpmFallback: boolean) {
    this.runner = new BootstrapInstallRunner(context, useNpmFallback);
    this.confirmation = new BootstrapInstallConfirmation(context, useNpmFallback);
    this.ages = new LockfileAgeService(context);
  }

  /**
   * Performs fresh install from package.json
   *
   * Workflow:
   * 1. Show header explaining what will happen
   * 2. Ask user for confirmation
   * 3. Execute install command
   * 4. Show result
   *
   * @returns ServiceResult - true if succeeded, false if failed, null if skipped
   */
  async run(): Promise<ServiceResult> {
    this.confirmation.showHeader();

    const shouldRun = await this.confirmation.confirmRun(await this.areAgesFine());
    if (!shouldRun) {
      return null;
    }

    const spinner = this.confirmation.showProgress();
    const result = this.runner.run();

    if (result.success) {
      this.confirmation.showSuccess(spinner);
      return true;
    }

    this.confirmation.showFailure(spinner);
    throw new InstallationFailureError("Bootstrap installation failed");
  }

  /**
   * Checks the versions npm takes from the lockfile without looking at their age
   */
  private async areAgesFine(): Promise<boolean> {
    const spinner = this.confirmation.showCheckingAges();
    try {
      const ages = await this.ages.check();
      spinner.stop();
      // Without a lockfile and node_modules npm looks everything up, and --before applies
      return ages ? this.confirmation.showAges(ages) : true;
    } catch (error) {
      spinner.stop();
      this.confirmation.showAgesNotChecked(error instanceof Error ? error.message : String(error));
      return false;
    }
  }
}
