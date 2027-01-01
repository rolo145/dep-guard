/**
 * Lockfile Age Service
 *
 * npm applies --before only to versions it has to look up. What package-lock.json already holds it installs as it is,
 * so those versions are checked here.
 *
 * @module install/bootstrap/LockfileAgeService
 */
import type { IExecutionContext } from "../../context/IExecutionContext";
import { type LockedEntry, readLockedPackages } from "../../context/lockfile";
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
  /** Versions from elsewhere: git, a URL, another registry */
  elsewhere: string[];
}

interface LockedVersion {
  name: string;
  version: string;
}

/** Enough to tell that nothing of a package is new, and much smaller than all its metadata */
const SHORT_METADATA = { accept: "application/vnd.npm.install-v1+json" };

/**
 * Finds out when the locked versions were published.
 */
export class LockfileAgeService {
  private readonly context: IExecutionContext;

  constructor(context: IExecutionContext) {
    this.context = context;
  }

  /**
   * Checks every version in the lockfile against the safety buffer
   *
   * @returns What was found, null without a lockfile
   * @throws Error when the lockfile can't be read
   */
  async check(): Promise<LockfileAges | null> {
    const packages = readLockedPackages();
    if (!packages) return null;

    const byName = new Map<string, Set<string>>();
    const elsewhere = new Set<string>();
    Object.entries(packages).forEach(([path, entry]) => {
      // Folders of this project, and what comes inside another package and is as old as that one
      if (!path.includes("node_modules/") || entry.link || entry.inBundle) return;

      const locked = this.getLockedVersion(path, entry);
      if (!locked) {
        elsewhere.add(path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length));
        return;
      }
      byName.set(locked.name, (byName.get(locked.name) ?? new Set()).add(locked.version));
    });

    const ages: LockfileAges = { checked: 0, tooNew: [], unknown: [], elsewhere: [...elsewhere] };
    const waiting = [...byName];
    const work = async (): Promise<void> => {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        await this.checkPackage(next[0], [...next[1]], ages);
      }
    };
    await Promise.all(Array.from({ length: MAX_CONCURRENT_LOOKUPS }, work));

    ages.tooNew.sort((a, b) => a.spec.localeCompare(b.spec));
    ages.unknown.sort();
    return ages;
  }

  /**
   * Reads what will be downloaded from the address, which is what npm goes by; the names beside it are only labels.
   *
   * @returns Null when it isn't from the public registry
   */
  private getLockedVersion(path: string, { name, version, resolved }: LockedEntry): LockedVersion | null {
    if (!resolved) {
      // npm can leave addresses out (omit-lockfile-registry-resolved)
      return version ? { name: name ?? path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length), version } : null;
    }
    if (!resolved.startsWith(`${NPM_REGISTRY_URL}/`)) return null;

    const [wanted, file] = decodeURIComponent(resolved.slice(NPM_REGISTRY_URL.length + 1)).split("/-/");
    const prefix = `${wanted.split("/").at(-1)}-`;
    return file?.startsWith(prefix) && file.endsWith(".tgz") ? { name: wanted, version: file.slice(prefix.length, -".tgz".length) } : null;
  }

  private async checkPackage(name: string, versions: string[], ages: LockfileAges): Promise<void> {
    const { cutoff } = this.context;
    ages.checked += versions.length;

    try {
      const { modified } = await this.load<{ modified?: string }>(name, SHORT_METADATA);
      // Publishing anything counts as a change, so nothing in it can be newer
      if (modified && new Date(modified) <= cutoff) return;

      const { time = {} } = await this.load<{ time?: Record<string, string> }>(name);
      versions.forEach((version) => {
        const spec = `${name}@${version}`;
        if (!time[version]) ages.unknown.push(spec);
        else if (new Date(time[version]) > cutoff) ages.tooNew.push({ spec, publishedAt: time[version] });
      });
    } catch {
      ages.unknown.push(...versions.map((version) => `${name}@${version}`));
    }
  }

  private async load<Metadata>(name: string, headers: Record<string, string> = {}, attempts = 2): Promise<Metadata> {
    try {
      const answer = await fetch(getPackageUrl(name), { headers, signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS) });
      if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
      return await answer.json() as Metadata;
    } catch (error) {
      if (attempts === 1) throw error;
      return this.load(name, headers, attempts - 1);
    }
  }
}
