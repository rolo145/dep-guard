/**
 * Argument Parser
 *
 * Parses command-line arguments for the dep-guard CLI.
 * Uses ArgumentValidator for validation.
 *
 * @module args/ArgumentParser
 */
import { DEFAULT_SCRIPTS, SAFETY_BUFFER_DAYS } from "../defaults";
import { exitWithError } from "../errors";
import { ArgumentValidator } from "./ArgumentValidator";
import { ValidationError, IncompatibleFlagsError, InvalidFlagForCommandError } from "./errors";
import type { CliOptions } from "./types";
import type { Subcommand } from "./SubcommandParser";

/** Script flags that can be configured via CLI */
const SCRIPT_FLAGS = ["lint", "typecheck", "test", "build"] as const;
type ScriptFlag = typeof SCRIPT_FLAGS[number];

/** Flags followed by a value, as "--days 14" or "--days=14" */
const FLAGS_WITH_VALUES = ["--days", "-d", ...SCRIPT_FLAGS.map((flag) => `--${flag}`)];

/** Flags on their own */
const SWITCHES = ["--allow-npm-install", "--allow-unchecked", "--dry-run", "--json", "-D", "--save-dev"];

/**
 * Parses command-line arguments into structured CLI options.
 *
 * Supports:
 * - Numeric options: --days/-d
 * - String options: --lint, --typecheck, --test, --build
 */
export class ArgumentParser {
  private args: string[];
  private validator: ArgumentValidator;
  private subcommand?: Subcommand;

  constructor(args: string[], subcommand?: Subcommand) {
    this.args = args.flatMap((arg) => ArgumentParser.splitValue(arg));
    this.validator = new ArgumentValidator();
    this.subcommand = subcommand;
  }

  /**
   * Splits "--days=14" into the flag and its value
   */
  private static splitValue(arg: string): string[] {
    const at = arg.indexOf("=");
    const flag = arg.slice(0, at);
    return at > 0 && FLAGS_WITH_VALUES.includes(flag) ? [flag, arg.slice(at + 1)] : [arg];
  }

  /**
   * Refuses flags dep-guard doesn't know. Left out silently, a mistyped --dry-run would start the real update.
   *
   * @throws ValidationError for the first unknown flag
   */
  private refuseUnknownFlags(): void {
    const unknown = this.args.find((arg, index) =>
      arg.startsWith("-") &&
      !FLAGS_WITH_VALUES.includes(arg) &&
      !SWITCHES.includes(arg) &&
      !FLAGS_WITH_VALUES.includes(this.args[index - 1]));

    if (unknown) {
      throw new ValidationError(unknown, `Unknown option: ${unknown}. Run 'dep-guard --help' for the options`);
    }
  }

  /**
   * Checks if a flag is present in the arguments
   */
  hasFlag(...flags: string[]): boolean {
    return flags.some((flag) => this.args.includes(flag));
  }

  /**
   * Extracts non-flag arguments (package names)
   * Returns all arguments that are not flags or flag values
   *
   * Filters out:
   * - Flags (arguments starting with -)
   * - Values following flags that require values (--days, --lint, etc.)
   */
  parsePackageArgs(): string[] {
    const result: string[] = [];

    for (let i = 0; i < this.args.length; i++) {
      const arg = this.args[i];

      // Skip flags
      if (arg.startsWith("-")) {
        // If this flag requires a value, skip the next argument too
        if (FLAGS_WITH_VALUES.includes(arg)) {
          i++; // Skip the value
        }
        continue;
      }

      // This is not a flag, include it
      result.push(arg);
    }

    return result;
  }

  /**
   * Checks if the save-dev flag is present (-D or --save-dev)
   */
  hasSaveDevFlag(): boolean {
    return this.hasFlag("-D", "--save-dev");
  }

  /**
   * Finds the index of a flag in the arguments
   */
  private findFlagIndex(flag: string, shortFlag?: string): number {
    return this.args.findIndex((arg) => arg === flag || arg === shortFlag);
  }

  /**
   * Gets the value following a flag
   */
  private getFlagValue(index: number): string | undefined {
    return this.args[index + 1];
  }

  /**
   * Parses a numeric option from arguments
   *
   * @returns The parsed number or null if not found
   * @throws ValidationError if value is invalid
   */
  private parseNumericOption(flag: string, shortFlag?: string): number | null {
    const index = this.findFlagIndex(flag, shortFlag);
    if (index === -1) {
      return null;
    }

    const value = this.getFlagValue(index);
    return this.validator.validateNumeric(flag, value as string);
  }

  /**
   * Parses a string option from arguments
   *
   * @returns The parsed string or null if not found
   * @throws ValidationError if value is invalid
   */
  private parseStringOption(flag: string): string | null {
    const index = this.findFlagIndex(flag);
    if (index === -1) {
      return null;
    }

    const value = this.getFlagValue(index);
    return this.validator.validateString(flag, value as string);
  }

  /**
   * Parses all script options using config-driven approach
   */
  private parseScriptOptions(scripts: Record<ScriptFlag, string>): void {
    for (const flag of SCRIPT_FLAGS) {
      const value = this.parseStringOption(`--${flag}`);
      if (value) {
        scripts[flag] = value;
      }
    }
  }

  /**
   * Validates that incompatible flag combinations are not used
   *
   * @param options - Parsed CLI options to validate
   * @throws IncompatibleFlagsError if incompatible flags are detected
   * @throws InvalidFlagForCommandError if command-specific flags are misused
   */
  private validateFlagCombinations(options: CliOptions): void {
    // A forgotten dash ("update dry-run") would start the real thing
    const [extra] = this.parsePackageArgs();
    if (extra && this.subcommand && ["install", "update", "quality"].includes(this.subcommand)) {
      throw new ValidationError(extra, `"${this.subcommand}" takes only options, not "${extra}"`);
    }

    // --dry-run can only be used with the "update" command
    if (options.dryRun && this.subcommand && this.subcommand !== "update") {
      throw new InvalidFlagForCommandError("--dry-run", this.subcommand, ["update"]);
    }

    // --allow-unchecked stands for an answer, and these commands ask
    if (options.allowUnchecked && this.subcommand && !(["npq", "scfw"].includes(this.subcommand) || options.dryRun)) {
      throw new InvalidFlagForCommandError("--allow-unchecked", this.subcommand, ["npq", "scfw", "update --dry-run"]);
    }

    // --dry-run cannot be used with custom quality check scripts
    if (options.dryRun) {
      const conflictingFlags: string[] = [];

      if (options.scripts.lint !== DEFAULT_SCRIPTS.lint) {
        conflictingFlags.push("--lint");
      }
      if (options.scripts.typecheck !== DEFAULT_SCRIPTS.typecheck) {
        conflictingFlags.push("--typecheck");
      }
      if (options.scripts.test !== DEFAULT_SCRIPTS.test) {
        conflictingFlags.push("--test");
      }
      if (options.scripts.build !== DEFAULT_SCRIPTS.build) {
        conflictingFlags.push("--build");
      }

      if (conflictingFlags.length > 0) {
        throw new IncompatibleFlagsError("--dry-run", conflictingFlags);
      }
    }

    // --save-dev/-D can only be used with the "add" command
    if (this.subcommand && this.subcommand !== "add") {
      if (this.hasSaveDevFlag()) {
        const flag = this.hasFlag("-D") ? "-D" : "--save-dev";
        throw new InvalidFlagForCommandError(flag, this.subcommand, ["add"]);
      }
    }

    // --json is only valid for npq, scfw, quality, and update
    if (options.json && this.subcommand && !["npq", "scfw", "quality", "update"].includes(this.subcommand)) {
      throw new InvalidFlagForCommandError("--json", this.subcommand, ["npq", "scfw", "quality", "update"]);
    }

    // --json on update only makes sense with --dry-run (the interactive update has no JSON output)
    if (options.json && this.subcommand === "update" && !options.dryRun) {
      throw new ValidationError("--json", "--json requires --dry-run when used with the update command");
    }
  }

  /**
   * Parses all arguments and returns CLI options
   *
   * @throws ValidationError if any argument is invalid
   */
  parse(): CliOptions {
    this.refuseUnknownFlags();

    const options: CliOptions = {
      days: SAFETY_BUFFER_DAYS,
      scripts: { ...DEFAULT_SCRIPTS },
      allowNpmInstall: false,
      dryRun: false,
    };

    // Parse --days/-d
    const days = this.parseNumericOption("--days", "-d");
    if (days !== null) {
      options.days = days;
    }

    // Parse --allow-npm-install flag
    if (this.hasFlag("--allow-npm-install")) {
      options.allowNpmInstall = true;
    }

    // Parse --allow-unchecked flag
    if (this.hasFlag("--allow-unchecked")) {
      options.allowUnchecked = true;
    }

    // Parse --dry-run flag
    if (this.hasFlag("--dry-run")) {
      options.dryRun = true;
    }

    // Parse --json flag
    if (this.hasFlag("--json")) {
      options.json = true;
    }

    // Parse all script options
    this.parseScriptOptions(options.scripts);

    // Validate flag combinations
    this.validateFlagCombinations(options);

    return options;
  }

  /**
   * Parses arguments with error handling
   * Prints error message and exits on validation failure
   */
  parseOrExit(): CliOptions {
    try {
      return this.parse();
    } catch (error) {
      if (error instanceof ValidationError) {
        exitWithError(`Error: ${error.message}`);
      }
      throw error;
    }
  }
}
