/**
 * Lockfile Age Service
 *
 * npm applies --before only to versions it has to look up. What package-lock.json already holds it installs as it is,
 * so those versions are checked here.
 *
 * @module install/lockfile/LockfileAgeService
 */
import type { IExecutionContext } from "../../context/IExecutionContext";
import { getSpecs, type PackageJson } from "../../context/PackageJsonReader";
import { findLeftOut, getPackageName, getRegistryPackage, isInstalled, type Lockfile, readLockfile, readManifests } from "../../context/lockfile";
import { NPM_REGISTRY_URL, MAX_CONCURRENT_LOOKUPS, REGISTRY_TIMEOUT_MS } from "../../constants/network";
import { VersionAnalyzer } from "../../ncu/VersionAnalyzer";
import { getPackageUrl } from "../../ncu/registry";

/** What is known about the locked versions */
export interface LockfileAges {
  /** How many versions were looked up */
  checked: number;
  /** Versions newer than the safety buffer allows */
  tooNew: { spec: string; publishedAt: string }[];
  /** Versions the registry said nothing about */
  unknown: string[];
  /** Packages from elsewhere by where: git, a URL, another registry */
  elsewhere: Record<string, string[]>;
  /** Whether some of those are asked for only by a dependency, which npm refuses unless told otherwise */
  hasIndirect: boolean;
}

/** Enough to tell that nothing of a package is new, and much smaller than all its metadata */
const SHORT_METADATA = { accept: "application/vnd.npm.install-v1+json" };

/** An archive of a package, wherever it is */
const ARCHIVE = /\.(?:tgz|tar|tar\.gz)$/i;

/**
 * Whether a package comes from elsewhere than the registry. Only forms known to be fine are let through: npm reads many
 * things as an address of a git repository.
 */
function isOutside(spec: string): boolean {
  const text = spec.trim();
  if (/^(?:npm|workspace|catalog):/i.test(text)) return false;
  if (ARCHIVE.test(text)) return true;
  // A folder is the project's own
  return /[:/]/.test(text) && !/^(?:file:|link:|\.{1,2}[\\/]|~[\\/]|[\\/]|[a-z]:[\\/])/i.test(text);
}

/** How many packages asking for the same alias are looked up */
const MAX_ASKED = 5;

/** After this many packages without an answer the rest isn't asked for */
const MAX_FAILURES = 10;

const RETRY_AFTER_MS = 1000;

/**
 * Finds out when the locked versions were published.
 */
export class LockfileAgeService {
  private readonly context: IExecutionContext;
  private failures = 0;

  constructor(context: IExecutionContext) {
    this.context = context;
  }

  /**
   * Checks the versions in the lockfile against the safety buffer
   *
   * @param onlyMissing - Leave out what is in node_modules already: installing something else brings nothing new there
   * @throws Error when the lockfile can't be read
   */
  async check(onlyMissing: boolean = false): Promise<LockfileAges> {
    const lockfile = readLockfile();
    const { packages, root } = lockfile;
    const leftOut = onlyMissing ? findLeftOut(lockfile) : new Set<string>();
    const renamed: { path: string; name: string }[] = [];
    const indirect = new Set<string>();
    const byName = new Map<string, Set<string>>();
    const elsewhere = new Map<string, Set<string>>();
    const addElsewhere = (source: string, name: string): void => {
      elsewhere.set(source, (elsewhere.get(source) ?? new Set()).add(name));
    };
    Object.entries(packages).forEach(([path, entry]) => {
      // Folders of this project, and what comes inside another package and is as old as that one
      if (!path.includes("node_modules/") || entry.link || this.isBundled(path, packages)) return;

      if (onlyMissing && (leftOut.has(path) || isInstalled(lockfile, path))) return;

      const locked = getRegistryPackage(path, entry);
      if (!locked) {
        addElsewhere(this.getSource(entry.resolved ?? entry.version ?? "an unknown place"), getPackageName(path));
        indirect.add(getPackageName(path));
        return;
      }
      if (locked.name !== getPackageName(path)) renamed.push({ path, name: locked.name });
      byName.set(locked.name, (byName.get(locked.name) ?? new Set()).add(locked.version));
    });

    // What package.json asks for can be missing in the lockfile, or there is none
    const named = new Set([...elsewhere.values()].flatMap((names) => [...names]));
    const outside = readManifests(root).flatMap(getSpecs).filter(([, spec]) => isOutside(spec));
    outside.forEach(([name]) => indirect.delete(name));
    outside.filter(([name]) => !named.has(name)).forEach(([name, spec]) => {
      const path = `node_modules/${name}`;
      if (!(onlyMissing && path in packages && isInstalled(lockfile, path))) addElsewhere(this.getSource(spec), name);
    });

    // Installed under a name nobody gave it, it would pass for another package
    await Promise.all(renamed.map(async ({ path, name }) => {
      if (!await this.isAlias(path, name, lockfile)) addElsewhere(`another package, ${name}`, getPackageName(path));
    }));

    const ages: LockfileAges = {
      hasIndirect: indirect.size > 0,
      checked: 0,
      tooNew: [],
      unknown: [],
      elsewhere: Object.fromEntries([...elsewhere].map(([source, names]) => [source, [...names].sort()])),
    };
    const waiting = [...byName];
    const work = async (): Promise<void> => {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        if (this.failures < MAX_FAILURES) await this.checkPackage(next[0], [...next[1]], ages);
        else ages.unknown.push(...[...next[1]].map((version) => `${next![0]}@${version}`));
      }
    };
    await Promise.all(Array.from({ length: MAX_CONCURRENT_LOOKUPS }, work));

    ages.tooNew.sort((a, b) => a.spec.localeCompare(b.spec));
    ages.unknown.sort();
    return ages;
  }

  /**
   * Whether it comes inside a package above it. What the project itself or its workspace bundles doesn't: npm downloads it.
   *
   * npm goes by what the package above says too, and not by the "inBundle" beside the entry.
   */
  private isBundled(path: string, packages: Lockfile["packages"]): boolean {
    if (packages[path].resolved) return false;

    const parts = path.split("/node_modules/");
    return parts.slice(1).some((name, index) => {
      const above = parts.slice(0, index + 1).join("/node_modules/");
      const bundle = above.includes("node_modules/") && packages[above]?.bundleDependencies;
      return bundle === true || (Array.isArray(bundle) && bundle.includes(name));
    });
  }

  /**
   * Whether a package really asks for another one under this name. The lockfile alone could say anything, so what a
   * dependency asks for is looked up in the registry.
   */
  private async isAlias(path: string, target: string, { packages, root }: Lockfile): Promise<boolean> {
    const name = getPackageName(path);
    const isTarget = (spec: unknown): boolean => typeof spec === "string" && VersionAnalyzer.parseAlias(spec)?.name === target;
    if (readManifests(root).flatMap(getSpecs).some(([alias, spec]) => alias === name && isTarget(spec))) return true;

    const asking = Object.entries(packages).filter(([from, entry]) => from.includes("node_modules/") && getSpecs(entry as PackageJson).some(([alias, spec]) => alias === name && isTarget(spec)));
    const answers = await Promise.all(asking.slice(0, MAX_ASKED).map(async ([from, entry]) => {
      const found = getRegistryPackage(from, entry);
      if (!found) return false;
      const { dependencies, optionalDependencies } = await this.load<PackageJson>(found.name, {}, 2, `/${found.version}`).catch((): PackageJson => ({}));
      return isTarget({ ...dependencies, ...(optionalDependencies as Record<string, string> | undefined) }[name]);
    }));
    return answers.includes(true);
  }

  /** Where an address leads, short enough to read: the host, or the whole address when it has none */
  private getSource(resolved: string): string {
    return URL.canParse(resolved) ? new URL(resolved).host || resolved : resolved;
  }

  private async checkPackage(name: string, versions: string[], ages: LockfileAges): Promise<void> {
    const { cutoff } = this.context;

    try {
      const { modified } = await this.load<{ modified?: string }>(name, SHORT_METADATA);
      // Publishing anything counts as a change, so nothing in it can be newer
      if (modified && new Date(modified) <= cutoff) {
        ages.checked += versions.length;
        return;
      }

      const { time = {} } = await this.load<{ time?: Record<string, string> }>(name);
      versions.forEach((version) => {
        const spec = `${name}@${version}`;
        if (!time[version]) {
          ages.unknown.push(spec);
          return;
        }
        ages.checked += 1;
        // Also a date that is none
        if (!(new Date(time[version]) <= cutoff)) ages.tooNew.push({ spec, publishedAt: time[version] });
      });
    } catch {
      this.failures += 1;
      ages.unknown.push(...versions.map((version) => `${name}@${version}`));
    }
  }

  private async load<Metadata>(name: string, headers: Record<string, string> = {}, attempts = 2, rest = ""): Promise<Metadata> {
    try {
      const answer = await fetch(getPackageUrl(name) + rest, { headers, signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS) });
      if (answer.status === 404) attempts = 1;
      if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
      return await answer.json() as Metadata;
    } catch (error) {
      if (attempts === 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
      return this.load(name, headers, attempts - 1, rest);
    }
  }
}
