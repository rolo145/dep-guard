/**
 * Lockfile Age Confirmation
 *
 * Shows how old the locked versions are, and asks when some are too new.
 *
 * @module install/lockfile/LockfileAgeConfirmation
 */
import { confirm } from "@inquirer/prompts";
import { logger } from "../../logger";
import { plain } from "../../utils/text";
import { withCancellationHandling } from "../../errors";
import type { IExecutionContext } from "../../context/IExecutionContext";
import type { LockfileAges } from "./LockfileAgeService";

/** A long list would push the question off the screen */
const MAX_SHOWN = 10;

const shorten = (names: readonly string[]): string =>
  names.length > MAX_SHOWN ? `${names.slice(0, MAX_SHOWN).map(plain).join(", ")} and ${names.length - MAX_SHOWN} more` : names.map(plain).join(", ");

/**
 * Handles what the user sees of the lockfile check.
 */
export class LockfileAgeConfirmation {
  private readonly context: IExecutionContext;

  constructor(context: IExecutionContext) {
    this.context = context;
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
      logger.warning(`Not from the public npm registry but from ${plain(source)}, so the age was not checked: ${shorten(names)}`);
    });
    if (tooNew.length) {
      logger.warning(`package-lock.json holds versions less than ${days} days old, and npm installs them as they are:`);
      tooNew.forEach(({ spec, publishedAt }) => logger.info(`  • ${plain(spec)} (published ${plain(publishedAt.slice(0, 10))})`));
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
   * Asks whether to install something although the lockfile would bring versions that are not fine
   *
   * @param isUnchecked - Whether nothing could be checked, so there is nothing to name
   * @returns True if the user wants to go on
   */
  async confirmOthers(isUnchecked: boolean = false): Promise<boolean> {
    return withCancellationHandling(() =>
      confirm({
        message: isUnchecked ? "Go on without the check?" : "They would be installed too. Go on?",
        default: false,
      }),
    );
  }
}
