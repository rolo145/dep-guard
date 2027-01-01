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
import { findLeftOut, isInstalled, type LockedEntry, type Lockfile, readLockfile, readManifests } from "../../context/lockfile";
import { NPM_REGISTRY_URL, MAX_CONCURRENT_LOOKUPS, REGISTRY_TIMEOUT_MS } from "../../constants/network";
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
}

interface LockedVersion {
  name: string;
  version: string;
}

/** Enough to tell that nothing of a package is new, and much smaller than all its metadata */
const SHORT_METADATA = { accept: "application/vnd.npm.install-v1+json" };

/** The address of a published version, which nothing may follow: "/@vue/reactivity/-/reactivity-3.5.0.tgz" */
const TARBALL = /^\/((?:@[\w.~-]+\/)?([\w.~-]+))\/-\/([\w.~-]+)-(\d+\.\d+\.\d+(?:-[\w.-]+)?)\.tgz$/;

/** A version and not a tag, a range or an address */
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/;

const PACKAGE = /^(?:@[\w.~-]+\/)?[\w.~-]+$/;

/** An address of a package: git, a URL or an archive. A folder is the project's own. */
const isOutside = (spec: string): boolean =>
  /^(?:git|github|gitlab|bitbucket|gist|https?)[+:]/i.test(spec) || /^[\w.-]+@[\w.-]+:/.test(spec) ||
  /^[\w.-]+\/[\w.-]+(?:#.*)?$/.test(spec) || /^(?!npm:|workspace:|catalog:).*\.(?:tgz|tar|tar\.gz)$/i.test(spec);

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
    const aliases = this.findAliases(packages);
    const byName = new Map<string, Set<string>>();
    const elsewhere = new Map<string, Set<string>>();
    const addElsewhere = (source: string, name: string): void => {
      elsewhere.set(source, (elsewhere.get(source) ?? new Set()).add(name));
    };
    Object.entries(packages).forEach(([path, entry]) => {
      // Folders of this project, and what comes inside another package and is as old as that one
      if (!path.includes("node_modules/") || entry.link || this.isBundled(path, packages)) return;

      if (onlyMissing && (leftOut.has(path) || isInstalled(lockfile, path))) return;

      const locked = this.getLockedVersion(path, entry);
      if (!locked) {
        addElsewhere(this.getSource(entry.resolved ?? entry.version ?? "an unknown place"), this.getName(path));
        return;
      }
      // Installed under a name nobody gave it, it would pass for another package
      if (locked.name !== this.getName(path) && !aliases.has(`${this.getName(path)} ${locked.name}`)) {
        addElsewhere(`another package, ${locked.name}`, this.getName(path));
      }
      byName.set(locked.name, (byName.get(locked.name) ?? new Set()).add(locked.version));
    });

    // What package.json asks for can be missing in the lockfile, or there is none
    const named = new Set([...elsewhere.values()].flatMap((names) => [...names]));
    readManifests(root).flatMap(getSpecs).filter(([name, spec]) => isOutside(spec) && !named.has(name)).forEach(([name, spec]) => {
      const path = `node_modules/${name}`;
      if (!(onlyMissing && path in packages && isInstalled(lockfile, path))) addElsewhere(this.getSource(spec), name);
    });

    const ages: LockfileAges = {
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

  /** Names given in package.json files: "vue-old": "npm:vue@2.7.0" */
  private findAliases(packages: Lockfile["packages"]): Set<string> {
    const specs = Object.values(packages).flatMap((entry) => getSpecs(entry as PackageJson));
    return new Set(specs.flatMap(([name, spec]) => {
      const [, target] = /^npm:((?:@[^/]+\/)?[^@]+)/.exec(spec) ?? [];
      return target ? [`${name} ${target}`] : [];
    }));
  }

  private getName(path: string): string {
    return path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
  }

  /** Where an address leads, short enough to read: the host, or the whole address when it has none */
  private getSource(resolved: string): string {
    return URL.canParse(resolved) ? new URL(resolved).host || resolved : resolved;
  }

  /**
   * Reads what will be downloaded from the address, which is what npm goes by; the names beside it are only labels.
   *
   * @returns Null when it isn't exactly an address of a version in the public registry
   */
  private getLockedVersion(path: string, { name, version, resolved }: LockedEntry): LockedVersion | null {
    if (!resolved) {
      // npm can leave addresses out (omit-lockfile-registry-resolved)
      const found = name ?? this.getName(path);
      return PACKAGE.test(found) && EXACT_VERSION.test(version ?? "") ? { name: found, version: version! } : null;
    }
    if (!URL.canParse(resolved)) return null;

    const { origin, username, pathname, search, hash } = new URL(resolved);
    const [, wanted, last, file, found] = TARBALL.exec(pathname.replace(/%2f/gi, "/")) ?? [];
    return origin === NPM_REGISTRY_URL && !username && !search && !hash && wanted && file === last ? { name: wanted, version: found } : null;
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
        if (new Date(time[version]) > cutoff) ages.tooNew.push({ spec, publishedAt: time[version] });
      });
    } catch {
      this.failures += 1;
      ages.unknown.push(...versions.map((version) => `${name}@${version}`));
    }
  }

  private async load<Metadata>(name: string, headers: Record<string, string> = {}, attempts = 2): Promise<Metadata> {
    try {
      const answer = await fetch(getPackageUrl(name), { headers, signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS) });
      if (answer.status === 404) attempts = 1;
      if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
      return await answer.json() as Metadata;
    } catch (error) {
      if (attempts === 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
      return this.load(name, headers, attempts - 1);
    }
  }
}
