/**
 * Error Handling Module
 *
 * Centralized error classes, utilities, and handlers for the CLI.
 * This is the single entrypoint for all error handling across the application.
 *
 * @module errors
 */
import { logger } from "../logger";
import { isStdoutReserved, writeJson } from "../utils/stdout";

/** Standard exit code for user cancellation (SIGINT) */
export const EXIT_CODE_CANCELLED = 130;

/** Standard exit code for fatal errors */
export const EXIT_CODE_ERROR = 1;

/**
 * Writes an error message to stderr and exits the process.
 * Uses process.stderr.write() to ensure the message is flushed before exit,
 * which is critical for tests and CI environments where console.error() may be buffered.
 *
 * @param message - The error message to write
 * @param exitCode - The exit code to use (default: EXIT_CODE_ERROR)
 */
export function exitWithError(message: string, exitCode: number = EXIT_CODE_ERROR): never {
  if (isStdoutReserved()) writeJson({ error: message.trim() });
  process.stderr.write(`${message}\n`);
  process.exit(exitCode);
}

/**
 * Base error class for all CLI errors.
 *
 * All domain-specific errors should extend this class to enable
 * centralized error handling and consistent error detection.
 */
export class CLIError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "CLIError";
  }
}

/**
 * Checks if an error is a CLIError (or subclass).
 *
 * @param error - The error to check
 * @returns True if this is a CLIError
 */
export function isCLIError(error: unknown): error is CLIError {
  return error instanceof CLIError;
}

/**
 * Error thrown when user cancels an operation (Ctrl+C or prompt exit).
 *
 * Wraps external prompt library errors to provide stable error detection
 * via instanceof instead of fragile string matching.
 */
export class UserCancellationError extends CLIError {
  constructor(cause?: Error) {
    super("Operation cancelled by user", { cause });
    this.name = "UserCancellationError";
  }
}

/**
 * Error thrown when installation fails.
 *
 * Thrown by install services when npm/scfw installation fails.
 */
export class InstallationFailureError extends CLIError {
  constructor(message: string) {
    super(message);
    this.name = "InstallationFailureError";
  }
}

/**
 * Error thrown when required prerequisites are missing.
 *
 * Thrown by PrerequisiteValidator when scfw is not available
 * and --allow-npm-install is not used.
 */
export class PrerequisiteError extends CLIError {
  constructor(message: string) {
    super(message);
    this.name = "PrerequisiteError";
  }
}

/**
 * Checks if an error represents user cancellation from prompt libraries.
 *
 * @param error - The error to check
 * @returns True if this is a user cancellation error
 */
export function isPromptCancellation(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "ExitPromptError" || error.message.includes("User force closed"))
  );
}

/**
 * Wraps an async function to convert prompt cancellation errors
 * into UserCancellationError.
 *
 * @param fn - Async function that may throw prompt cancellation
 * @returns Result of the function
 * @throws UserCancellationError if user cancels
 */
export async function withCancellationHandling<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isPromptCancellation(error)) {
      throw new UserCancellationError(error instanceof Error ? error : undefined);
    }
    throw error;
  }
}

/**
 * Checks if an error is a user cancellation.
 *
 * @param error - The error to check
 * @returns True if this is a UserCancellationError
 */
export function isUserCancellation(error: unknown): error is UserCancellationError {
  return error instanceof UserCancellationError;
}

/** Whether npm has been started: from then on dependencies may have changed, even when it is stopped halfway */
let hasInstallStarted = false;

/**
 * Remembers that an install is starting. Called right before every command that changes dependencies.
 */
export function markInstallStarted(): void {
  hasInstallStarted = true;
}

/**
 * Says what a cancelled run has left behind
 */
export function describeCancelled(): string {
  return hasInstallStarted ?
    "An install had already run: package.json, package-lock.json and node_modules may have changed." :
    "No changes were made to your dependencies.";
}

/**
 * Logs user cancellation message.
 * Call this when handling a UserCancellationError.
 */
export function logCancellation(): void {
  console.log("\n");
  logger.info("Operation cancelled by user");
  logger.info(describeCancelled());
}

/**
 * Handles fatal CLI errors.
 * Logs the error message and exits with error code.
 *
 * @param error - The error that occurred
 */
export function handleFatalError(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  exitWithError(`\nFatal error: ${message}`);
}
