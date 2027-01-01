/**
 * Lockfile Check Service
 *
 * Stands before every install: npm puts in what the lockfile holds, not only what was asked for.
 *
 * @module install/lockfile/LockfileCheckService
 */
import { LockfileAgeConfirmation } from "./LockfileAgeConfirmation";
import { LockfileAgeService } from "./LockfileAgeService";
import { allowOtherSources } from "../../utils/npm";
import type { IExecutionContext } from "../../context/IExecutionContext";

/**
 * Service for checking the age of locked versions and showing the result.
 */
export class LockfileCheckService {
  private readonly ages: LockfileAgeService;
  private readonly confirmation: LockfileAgeConfirmation;
  private hasIndirect = false;

  constructor(context: IExecutionContext) {
    this.ages = new LockfileAgeService(context);
    this.confirmation = new LockfileAgeConfirmation(context);
  }

  /**
   * Checks the versions npm takes from the lockfile without looking at their age
   *
   * @param onlyMissing - Leave out what is installed already
   * @returns Whether all of them respect the safety buffer
   */
  async areAgesFine(onlyMissing: boolean = false): Promise<boolean> {
    return await this.look(onlyMissing) === "fine";
  }

  /**
   * Checks what would come along with the packages someone installs, and asks when it is not fine
   *
   * @returns Whether to go on
   */
  async allowOthers(): Promise<boolean> {
    const result = await this.look(true);
    if (result === "fine") return true;
    const isAllowed = await this.confirmation.confirmOthers(result === "not_checked");
    if (isAllowed) this.acceptListed();
    return isAllowed;
  }

  /**
   * Called after a Yes to what was listed: npm may then take also those that only a dependency asks for
   */
  acceptListed(): void {
    if (this.hasIndirect) allowOtherSources();
  }

  private async look(onlyMissing: boolean): Promise<"fine" | "not_fine" | "not_checked"> {
    const spinner = this.confirmation.showCheckingAges();
    try {
      const ages = await this.ages.check(onlyMissing);
      this.hasIndirect = ages.hasIndirect;
      spinner.stop();
      return this.confirmation.showAges(ages) ? "fine" : "not_fine";
    } catch (error) {
      spinner.stop();
      this.confirmation.showAgesNotChecked(error instanceof Error ? error.message : String(error));
      return "not_checked";
    }
  }
}
