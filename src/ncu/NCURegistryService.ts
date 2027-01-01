/**
 * NCU Registry Service
 *
 * Handles interactions with the NPM registry API to fetch package metadata
 * and determine safe versions based on publish date filtering.
 *
 * Safety mechanism: Only considers versions published at least N days ago
 * to allow time for community security review and vulnerability discovery.
 *
 * Performance: Batches registry requests with concurrency control to optimize
 * API calls while respecting rate limits.
 *
 * @module ncu/NCURegistryService
 */
import type { IExecutionContext } from "../context/IExecutionContext";
import { VersionAnalyzer } from "./VersionAnalyzer";
import { logger } from "../logger";
import { MAX_CONCURRENT_REQUESTS } from "../constants/network";
import { getLockedVersion, type Lockfile, readLockfile } from "../context/lockfile";
import { SEMVER_PATTERN } from "../constants/semver";
import { PackageResolverService } from "./PackageResolverService";
import { RegistryFetchError } from "./errors";

/** What is known about the version to offer */
type SafeVersion =
  | { outcome: "safe" | "private"; version: string }
  | { outcome: "too_new" }
  | { outcome: "failed" };

/**
 * Service for filtering updates based on publish date and registry data.
 */
export class NCURegistryService {
  private readonly context: IExecutionContext;
  private readonly resolver: PackageResolverService;

  /** Packages left out because the registry didn't answer */
  readonly notChecked: string[] = [];

  /**
   * Creates a new NCURegistryService instance.
   *
   * @param context - Workflow context for accessing configuration and dependencies
   */
  constructor(context: IExecutionContext) {
    this.context = context;
    this.resolver = new PackageResolverService(context);
  }

  /**
   * Finds the latest version of a package that was published at least N days ago
   *
   * @param packageName - Full package name (e.g., "chalk" or "@vue/reactivity")
   * @param suggestedVersion - The latest version suggested by npm-check-updates
   * @returns The version and what is known about its age
   */
  private async findSafeVersion(packageName: string, suggestedVersion: string): Promise<SafeVersion> {
    try {
      const { version } = await this.resolver.resolveLatestSafeVersion(packageName);
      return version ? { outcome: "safe", version } : { outcome: "too_new" };
    } catch (error) {
      // npm-check-updates knows it and the public registry doesn't: it comes from a private one. npm itself still
      // refuses a version that is too new, when that registry says when it was published.
      if (error instanceof RegistryFetchError && error.statusCode === 404) {
        const version = VersionAnalyzer.cleanVersion(suggestedVersion);
        // Only an exact version can be installed; npm-check-updates can suggest "2.x".
        return SEMVER_PATTERN.test(version) ? { outcome: "private", version } : { outcome: "failed" };
      }
      return { outcome: "failed" };
    }
  }

  /**
   * Processes a batch of packages with concurrency control
   *
   * @param batch - Array of [packageName, suggestedVersion] tuples
   * @returns Array of results for each package in the batch
   */
  private async processBatch(
    batch: Array<[string, string]>,
  ): Promise<Array<{ name: string; suggestedVersion: string; found: SafeVersion }>> {
    return Promise.all(batch.map(async ([name, suggestedVersion]) => ({
      name,
      suggestedVersion,
      found: await this.findSafeVersion(name, suggestedVersion),
    })));
  }

  /** An unreadable lockfile only means less to compare with. */
  private readLocked(): Lockfile | null {
    try {
      return readLockfile();
    } catch {
      return null;
    }
  }

  /**
   * Filters package updates to only include versions published at least N days ago
   *
   * For packages where the latest version is too new, finds the most recent version
   * that's old enough. Skips packages where no safe version is available, where it would be older than what the project
   * has, and where the registry didn't answer.
   *
   * Performance: Processes packages in batches with controlled concurrency
   * to optimize API calls while respecting registry rate limits.
   *
   * Logs progress to console:
   * - Skipped packages (no safe version or already up to date)
   * - Packages using older version due to recency filter
   *
   * @param updates - Raw updates from npm-check-updates (package name -> latest version)
   * @returns Filtered updates object with only safe versions
   */
  async filterUpdatesByAge(updates: Record<string, string>): Promise<Record<string, string>> {
    const { allDependencies, days } = this.context;

    const filtered: Record<string, string> = {};
    const entries = Object.entries(updates);
    const locked = this.readLocked();

    const spinner = logger.spinner("Filtering versions by safety buffer...");

    // Process packages in batches with controlled concurrency
    for (let i = 0; i < entries.length; i += MAX_CONCURRENT_REQUESTS) {
      const batch = entries.slice(i, i + MAX_CONCURRENT_REQUESTS);
      const batchNum = Math.floor(i / MAX_CONCURRENT_REQUESTS) + 1;
      const totalBatches = Math.ceil(entries.length / MAX_CONCURRENT_REQUESTS);

      spinner.text = `Checking batch ${batchNum}/${totalBatches} (${batch.length} packages)...`;

      // Process batch in parallel
      const results = await this.processBatch(batch);

      // Process results and update filtered object
      for (const { name, suggestedVersion, found } of results) {
        const show = (symbol: string, text: string): void => {
          spinner.stopAndPersist({ symbol, text: `${name}${text}` });
          spinner.start();
        };

        if (found.outcome === "failed") {
          this.notChecked.push(name);
          show("⚠", ` (left out: the age of ${suggestedVersion} could not be checked)`);
          continue;
        }
        if (found.outcome === "too_new") {
          show("⊘", " (no version old enough found)");
          continue;
        }

        const { version } = found;
        const current = allDependencies[name] ?? "";
        const installed = (locked && getLockedVersion(locked, name)) ?? "";

        if (VersionAnalyzer.cleanVersion(version) === VersionAnalyzer.cleanVersion(current)) {
          show("⊘", " (safe version matches current)");
          continue;
        }
        // The project can be ahead of the buffer, for example after a security fix taken early.
        const isOlder = !VersionAnalyzer.isNewer(version, current) || (version !== installed && !VersionAnalyzer.isNewer(version, installed));
        if (found.outcome === "safe" && isOlder) {
          show("⊘", ` (stays: ${version} is the newest version at least ${days} days old, and you have a newer one)`);
          continue;
        }

        filtered[name] = version;
        if (found.outcome === "private") {
          show("⚠", `: ${version} (not in the public registry, its age was not checked)`);
        } else if (version !== VersionAnalyzer.cleanVersion(suggestedVersion)) {
          show("📅", `: ${version} (newer ${suggestedVersion} not yet ${days} days old)`);
        } else {
          show("✓", `: ${version}`);
        }
      }
    }

    spinner.stop();
    logger.newLine();
    return filtered;
  }
}
