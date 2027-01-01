/**
 * Bootstrap Install Confirmation
 *
 * Handles user confirmation prompts and UI for fresh install operations.
 *
 * @module install/bootstrap/BootstrapInstallConfirmation.ts
 */
import { confirm } from "@inquirer/prompts";
import { logger } from "../../logger";
import { withCancellationHandling } from "../../errors";
import type { IExecutionContext } from "../../context/IExecutionContext";
import type { LockfileAges } from "./LockfileAgeService";

/** A long list would push the question off the screen */
const MAX_SHOWN = 10;

const shorten = (names: readonly string[]): string =>
  names.length > MAX_SHOWN ? `${names.slice(0, MAX_SHOWN).join(", ")} and ${names.length - MAX_SHOWN} more` : names.join(", ");

/**
 * Handles user confirmation workflow for fresh install from package.json.
 *
 * This confirmation is shown when user runs `dep-guard install` to perform
 * a fresh installation of all dependencies from package.json.
 */
export class BootstrapInstallConfirmation {
  private readonly context: IExecutionContext;
  private readonly useNpmFallback: boolean;

  constructor(context: IExecutionContext, useNpmFallback: boolean) {
    this.context = context;
    this.useNpmFallback = useNpmFallback;
  }

  /**
   * Shows fresh install header
   */
  showHeader(): void {
    logger.header("Fresh install from package.json", "📦");

    const method = this.useNpmFallback ? "npm install" : "scfw run npm install";
    logger.info(`This will run '${method} --ignore-scripts --before <date>' to:`);
    logger.info("  • Install all dependencies from package.json");
    logger.info("  • Bring package-lock.json in line with it");
    const cutoffDate = this.context.cutoff.toLocaleDateString();
    logger.info(`  • Only install versions published before ${cutoffDate} (${this.context.days} day safety buffer)`);
    logger.info("");
  }

  /**
   * Shows a spinner while the versions in the lockfile are looked up
   */
  showCheckingAges(): ReturnType<typeof logger.spinner> {
    return logger.spinner("Checking the age of the versions in package-lock.json...");
  }

  /**
   * Shows how old the locked versions are
   *
   * @param ages - What was found
   * @returns Whether all of them respect the safety buffer
   */
  showAges({ checked, tooNew, unknown, elsewhere }: LockfileAges): boolean {
    const { days } = this.context;

    // Could be a fork of yours, and could be what someone slipped into the lockfile
    Object.entries(elsewhere).forEach(([source, names]) => {
      logger.warning(`Not from the public npm registry but from ${source}, so the age was not checked: ${shorten(names)}`);
    });
    if (tooNew.length) {
      logger.warning(`package-lock.json holds versions less than ${days} days old, and npm installs them as they are:`);
      tooNew.forEach(({ spec, publishedAt }) => logger.info(`  • ${spec} (published ${publishedAt.slice(0, 10)})`));
    }
    if (unknown.length) {
      logger.warning(`The registry didn't say how old these versions are: ${shorten(unknown)}`);
    }

    const isFine = !tooNew.length && !unknown.length && !Object.keys(elsewhere).length;
    if (isFine && checked) logger.success(`All ${checked} versions checked in package-lock.json are at least ${days} days old`);
    return isFine;
  }

  /**
   * Shows that the ages could not be checked at all
   */
  showAgesNotChecked(reason: string): void {
    logger.warning(`The age of the locked versions was not checked: ${reason}`);
  }

  /**
   * Prompts user to confirm fresh install
   *
   * @param isSafe - Whether the locked versions respect the safety buffer; when not, the default answer is No
   * @returns True if user confirms, false otherwise
   */
  async confirmRun(isSafe: boolean = true): Promise<boolean> {
    const confirmed = await withCancellationHandling(() =>
      confirm({
        message: isSafe ? "Do you want to proceed with fresh install?" : "Install them anyway?",
        default: isSafe,
      }),
    );

    if (!confirmed) {
      logger.skip("Skipping fresh install");
    }

    return confirmed;
  }

  /**
   * Creates a spinner for install progress
   *
   * @returns Spinner instance
   */
  showProgress(): ReturnType<typeof logger.spinner> {
    const method = this.useNpmFallback ? "npm" : "scfw";
    return logger.spinner(`Installing dependencies via ${method}...`);
  }

  /**
   * Shows install success message
   *
   * @param spinner - Spinner to update
   */
  showSuccess(spinner: ReturnType<typeof logger.spinner>): void {
    spinner.succeed("Dependencies installed successfully");
    logger.success("Fresh install complete!");
  }

  /**
   * Shows install failure message
   *
   * @param spinner - Spinner to update
   */
  showFailure(spinner: ReturnType<typeof logger.spinner>): void {
    spinner.fail("Failed to install dependencies");
    logger.error("Install process aborted");
  }
}
