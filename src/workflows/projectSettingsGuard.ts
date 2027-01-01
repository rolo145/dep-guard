/**
 * Project Settings Guard
 *
 * Asks before a project's own npm settings are used.
 *
 * @module workflows/projectSettingsGuard
 */
import { confirm } from "@inquirer/prompts";
import { findProjectSettings } from "../context/projectSettings";
import { isPromptCancellation, PrerequisiteError } from "../errors";
import { logger } from "../logger";

/**
 * Shows settings of the project that change where packages come from or what runs, and asks
 *
 * @param canAsk - Whether someone is there to answer
 * @param isAllowed - Whether the answer was given by an option
 * @returns Whether to go on
 * @throws PrerequisiteError when nobody can be asked
 */
export async function allowProjectSettings({ canAsk, isAllowed }: { canAsk: boolean; isAllowed: boolean }): Promise<boolean> {
  const settings = findProjectSettings();
  if (!settings.length) return true;

  logger.warning("The project's .npmrc changes where packages come from or what npm runs, so the checks can be about something else:");
  settings.forEach((setting) => logger.info(`  • ${setting}`));
  if (isAllowed) return true;
  if (!canAsk) {
    throw new PrerequisiteError(`The project's .npmrc changes what the checks are about: ${settings.join(", ")}. Use --allow-unchecked if you trust it`);
  }

  try {
    return await confirm({ message: "Do you trust these settings?", default: false });
  } catch (error) {
    if (isPromptCancellation(error)) return false;
    throw error;
  }
}
