/**
 * NCU Confirmation
 *
 * Handles user prompts and UI for npm-check-updates.
 *
 * @module ncu/NCUConfirmation
 */
import { checkbox } from "@inquirer/prompts";
import { logger } from "../logger";
import { withCancellationHandling } from "../errors";
import { plain } from "../utils/text";
import { PROMPT_PAGE_SIZE } from "./constants";
import type { GroupedUpdates, PackageSelection } from "./types";
import type { PromptChoice } from "./PromptChoiceBuilder";

/**
 * Handles user interaction for update discovery and selection.
 */
export class NCUConfirmation {
  /**
   * Shows spinner while querying updates
   */
  showQueryingUpdates(): ReturnType<typeof logger.spinner> {
    return logger.spinner("Querying npm-check-updates...");
  }

  /**
   * Shows message when no updates are found
   *
   * @param isPartial - Whether some packages were not answered
   */
  showNoUpdates(isPartial: boolean = false): void {
    logger.success(isPartial ? "The other dependencies are up to date" : "All dependencies are up to date!");
  }

  /**
   * Shows packages the registry gave no version of
   */
  showUnanswered(names: readonly string[]): void {
    logger.warning(`No answer about ${names.map(plain).join(", ")}: the registry failed or doesn't have them, so updates of them are not known`);
  }

  /**
   * Shows a dependency that has to be updated by hand
   */
  showLeftOut(name: string, spec: string | undefined): void {
    logger.skip(spec ?
      `${plain(name)} (${plain(spec)}) is not installed from the registry under its own name, update it by hand` :
      `${plain(name)} is neither in dependencies nor in devDependencies, update it by hand`);
  }

  /**
   * Shows message with potential update count
   */
  showPotentialUpdates(count: number): void {
    logger.success(`Found ${count} potential updates`);
  }

  /**
   * Shows message when no safe updates remain after filtering
   */
  showNoSafeUpdates(days: number): void {
    logger.warning(`No updates available (nothing newer is at least ${days} days old)`);
  }

  /**
   * Shows that nothing can be offered because no age could be checked
   */
  showNotChecked(names: readonly string[]): void {
    logger.warning(`The age of the new versions of ${names.map(plain).join(", ")} could not be checked. Try again later`);
  }

  /**
   * Shows message with safe update count
   */
  showSafeUpdates(count: number): void {
    logger.success(`${count} safe updates available`);
  }

  /**
   * Shows summary of grouped updates
   */
  showGroupSummary(grouped: GroupedUpdates): void {
    logger.info(
      `Major: ${grouped.major.length}, Minor: ${grouped.minor.length}, Patch: ${grouped.patch.length}`,
    );
    logger.newLine();
  }

  /**
   * Prompts user to select packages to update
   *
   * @param choices - Prompt choices array
   * @returns Array of selected packages
   */
  async promptSelection(choices: PromptChoice[]): Promise<PackageSelection[]> {
    return withCancellationHandling(() =>
      checkbox({
        message: "Select packages to update (Space to select, Enter to confirm):",
        choices,
        loop: false,
        pageSize: PROMPT_PAGE_SIZE,
      }),
    );
  }
}
