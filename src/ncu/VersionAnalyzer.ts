/**
 * Version Analyzer
 *
 * Provides utilities for analyzing and categorizing semantic version changes.
 * Determines the type of version bump (major, minor, patch) and groups updates
 * accordingly for organized display and risk assessment.
 *
 * @module ncu/VersionAnalyzer
 */
import type { VersionBumpType, GroupedUpdates, PackageUpdate } from "./types";
import { STABLE_VERSION_PATTERN } from "../constants/semver";

interface SemverParts {
  major: number;
  minor: number;
  patch: number;
}

/**
 * Utility class for semantic version analysis and categorization.
 *
 * All methods are static as they are pure utility functions.
 *
 * @example
 * ```typescript
 * const cleaned = VersionAnalyzer.cleanVersion("^1.2.3");  // "1.2.3"
 * const parts = VersionAnalyzer.parseSemver("1.2.3");      // { major: 1, minor: 2, patch: 3 }
 * const type = VersionAnalyzer.getBumpType("1.0.0", "2.0.0");  // "major"
 * ```
 */
export class VersionAnalyzer {
  /**
   * Removes version prefix characters (^ and ~) from a version string
   *
   * NPM uses these characters to specify version ranges:
   * - ^ (caret): Allows changes that do not modify the left-most non-zero digit
   * - ~ (tilde): Allows patch-level changes only
   *
   * @param version - Version string that may include prefix (e.g., "^1.2.3")
   * @returns Clean version string without prefix (e.g., "1.2.3")
   */
  static cleanVersion(version: string): string {
    return version.replace(/^[\^~]/, "");
  }

  /**
   * Checks if a dependency comes from the registry under its own name
   *
   * An alias ("npm:other@1.0.0"), a git, file or URL dependency only borrows the name: the registry's package of that
   * name can belong to someone else.
   *
   * @param spec - What package.json says (e.g., "^1.2.3", "latest", "github:owner/repo#v1.0.0")
   */
  static isRegistrySpec(spec: string): boolean {
    return !/[:/]/.test(spec);
  }

  /**
   * Reads an alias as npm does: "npm:vue@^2.7.0" installs vue under another name
   *
   * @returns The real package and the range, which can be empty; null when it isn't an alias
   */
  static parseAlias(spec: string): { name: string; range: string } | null {
    const [, name, range = ""] = /^npm:((?:@[^/@]+\/)?[^@]*)(?:@(.*))?$/is.exec(spec.trim()) ?? [];
    return name === undefined ? null : { name, range: range.trim() };
  }

  /**
   * Checks if a version surely fits a range. Only "1.2.3", "^1.2.3" and "~1.2.3" are understood; for anything else the
   * answer is no.
   */
  static surelyFits(version: string, range: string): boolean {
    const [, sign, ...from] = /^([\^~]?)(\d+)\.(\d+)\.(\d+)$/.exec(range) ?? [];
    const now = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number);
    if (!from.length || !now) return version === range;

    const wanted = from.map(Number);
    // How many numbers have to stay: all without a sign, two for "~", and for "^" up to the first that isn't zero
    const fixed = sign === "^" ? Math.min(wanted.findIndex((part) => part > 0) + 1 || 3, 3) : sign === "~" ? 2 : 3;
    if (wanted.slice(0, fixed).some((part, index) => part !== now[index])) return false;
    const at = now.findIndex((part, index) => part !== wanted[index]);
    return at === -1 || now[at] > wanted[at];
  }

  /**
   * Checks if a registry spec names a version, so it can be older than the newest one
   *
   * "*", "latest" and other tags don't, and npm-check-updates says nothing about them.
   */
  static hasVersion(spec: string): boolean {
    return /^[\sv=^~<>]*\d/.test(spec);
  }

  /**
   * Checks if a version string is a stable release (major.minor.patch only)
   *
   * Excludes prerelease versions like:
   * - 1.0.0-alpha.1
   * - 2.0.0-beta.3
   * - 3.0.0-rc.1
   * - 1.0.0-next.5
   *
   * @param version - Version string to check
   * @returns True if version is stable (e.g., "1.2.3"), false if prerelease
   */
  static isStable(version: string): boolean {
    return /^\d+\.\d+\.\d+$/.test(version);
  }

  /**
   * Checks if a stable version is higher than what package.json says
   *
   * A range counts by the highest version it starts from, and a prerelease is lower than its release (5.0.0-rc.1 < 5.0.0).
   *
   * @param version - Stable version (e.g., "1.2.3")
   * @param spec - Version or range (e.g., "^1.2.3", ">=1.2", "5.0.0-rc.1")
   * @returns True if higher, or if there is no version to compare with (e.g., "latest")
   */
  static isNewer(version: string, spec: string): boolean {
    const next = version.split(".").map(Number);
    // The end of a range ("<3.0.0", "1.0.0 - 2.0.0") and build metadata say nothing about what the project has
    const starts = spec.replace(/<=?\s*[\w.-]+/g, "").replace(/\s-\s+\S+/g, "").replace(/\+[\w.-]+/g, "");
    const mentioned = [...starts.matchAll(/(?<![\w.-])v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(-[\w.-]+)?/g)];

    return mentioned.every(([, major, minor = "0", patch = "0", prerelease]) => {
      const now = [major, minor, patch].map(Number);
      const at = now.findIndex((part, index) => part !== next[index]);
      return at === -1 ? Boolean(prerelease) : next[at] > now[at];
    });
  }

  /**
   * Parses a semantic version string into its component parts
   *
   * Extracts major, minor, and patch numbers from a version string.
   * Handles version prefixes (^ and ~) by stripping them before parsing.
   *
   * @param version - Version string to parse (e.g., "1.2.3" or "^1.2.3")
   * @returns Object with major, minor, patch numbers, or null if invalid format
   */
  static parseSemver(version: string): SemverParts | null {
    const cleaned = VersionAnalyzer.cleanVersion(version);
    if (!STABLE_VERSION_PATTERN.test(cleaned)) {
      return null;
    }

    const [major, minor, patch] = cleaned.split(".").map(Number);
    return { major, minor, patch };
  }

  /**
   * Determines the type of semantic version bump between two versions
   *
   * Compares the major, minor, and patch numbers to identify which component changed.
   * Follows semantic versioning rules (semver.org):
   * - MAJOR: Breaking changes, incompatible API changes
   * - MINOR: New features, backwards compatible
   * - PATCH: Bug fixes, backwards compatible
   *
   * @param current - Current version string (e.g., "1.2.3" or "^1.2.3")
   * @param next - New version string (e.g., "2.0.0" or "^2.0.0")
   * @returns Type of version bump ("major", "minor", or "patch")
   */
  static getBumpType(current: string, next: string): VersionBumpType {
    if (!current || !next) {
      return "patch";
    }

    const currentParsed = VersionAnalyzer.parseSemver(current);
    const nextParsed = VersionAnalyzer.parseSemver(next);

    if (!currentParsed || !nextParsed) {
      return "patch";
    }

    if (nextParsed.major > currentParsed.major) {
      return "major";
    }

    if (nextParsed.minor > currentParsed.minor) {
      return "minor";
    }

    if (nextParsed.patch > currentParsed.patch) {
      return "patch";
    }

    return "patch";
  }

  /**
   * Groups available package updates by their semantic version bump type
   *
   * Categorizes each update as major, minor, or patch based on the version change.
   * This grouping is used for:
   * - Organized display (showing updates by risk level)
   * - Color coding (red for major, blue for minor, green for patch)
   * - User decision making (assess risk before updating)
   *
   * @param updates - Available updates (package name -> new version)
   * @param allDeps - Current dependencies (package name -> current version)
   * @returns Updates grouped by version bump type
   */
  static groupByType(
    updates: Record<string, string>,
    allDeps: Record<string, string>,
  ): GroupedUpdates {
    const grouped: GroupedUpdates = {
      major: [],
      minor: [],
      patch: [],
    };

    Object.entries(updates).forEach(([name, newVersion]) => {
      const currentVersion = allDeps[name];
      const bumpType = VersionAnalyzer.getBumpType(currentVersion, newVersion);

      grouped[bumpType].push({
        name,
        currentVersion,
        newVersion,
      });
    });

    return grouped;
  }

  /**
   * Calculates the maximum package name length from grouped updates
   *
   * Used for terminal output alignment - ensures version information lines up
   * across all packages regardless of name length.
   *
   * @param grouped - Package updates grouped by type
   * @returns Maximum character length of package names
   */
  static getMaxPackageNameLength(grouped: GroupedUpdates): number {
    const allPackages: PackageUpdate[] = [
      ...grouped.major,
      ...grouped.minor,
      ...grouped.patch,
    ];

    if (allPackages.length === 0) {
      return 0;
    }

    return Math.max(...allPackages.map(({ name }) => name.length));
  }
}
