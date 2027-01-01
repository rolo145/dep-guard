/**
 * Lockfile
 *
 * Reads what npm has locked.
 *
 * @module context/lockfile
 */
import fs from "fs";
import { join, relative } from "path";
import { FILES } from "../constants/files";
import { runWithOutput } from "../utils/command";

/** One package in the lockfile, as npm writes it */
export interface LockedEntry {
  name?: string;
  version?: string;
  /** Where it is downloaded from */
  resolved?: string;
  integrity?: string;
  /** Installed only where it fits ("darwin", "!win32"), when it can be left out */
  optional?: boolean;
  os?: string[];
  cpu?: string[];
  /** A folder of this project */
  link?: boolean;
  /** Packages that come inside this one */
  bundleDependencies?: string[] | boolean;
}

/** What npm has locked, and where */
export interface Lockfile {
  /** Packages by their path from the folder of the lockfile ("node_modules/vue") */
  packages: Record<string, LockedEntry>;
  /** What npm says it has put in node_modules, by the same paths */
  installed: Record<string, LockedEntry>;
  root: string;
  /** Path from that folder to this one: "" or, in a workspace, "packages/app" */
  here: string;
}

/**
 * Finds the folder npm works in. In a workspace it is the one of the whole project.
 */
function findRoot(): string {
  try {
    const { success, output } = runWithOutput("npm", ["prefix"]);
    return success ? output.split("\n").at(-1)!.trim() : process.cwd();
  } catch {
    return process.cwd();
  }
}

/**
 * Reads the list of packages from one lockfile
 */
function readPackages(root: string, file: string): Record<string, LockedEntry> {
  let packages: Record<string, LockedEntry> | undefined;
  try {
    ({ packages } = JSON.parse(fs.readFileSync(join(root, file), "utf8")) as Partial<Lockfile>);
  } catch {
    throw new Error(`could not read ${file}`);
  }
  if (!packages) throw new Error(`${file} is in the old format of npm 6`);
  return packages;
}

/** Not knowing what is installed only means that more is checked. */
function readInstalled(root: string): Record<string, LockedEntry> {
  try {
    return readPackages(root, FILES.INSTALLED_LOCK_JSON);
  } catch {
    return {};
  }
}

/**
 * Reads what npm starts from: its lockfile or, without one, what is in node_modules
 *
 * @returns Null when there is neither, so npm looks everything up
 * @throws Error when it can't be read, or is from npm 6 and older, which has no list of packages
 */
export function readLockfile(): Lockfile | null {
  const root = findRoot();
  const file = [FILES.NPM_SHRINKWRAP_JSON, FILES.PACKAGE_LOCK_JSON, FILES.INSTALLED_LOCK_JSON]
    .find((name) => fs.existsSync(join(root, name)));

  if (!file) {
    if (fs.existsSync(join(root, FILES.NODE_MODULES))) {
      throw new Error("there is no package-lock.json, and node_modules doesn't say what npm put there");
    }
    return null;
  }

  return { packages: readPackages(root, file), installed: readInstalled(root), root, here: relative(root, process.cwd()).replaceAll("\\", "/") };
}

/**
 * Checks if a locked package is in node_modules already, so npm brings nothing new for it
 *
 * The list in node_modules is only a file and can say anything, so the package has to be there too, and the contents
 * have to be pinned by a checksum or a commit.
 */
export function isInstalled({ packages, installed, root }: Lockfile, path: string): boolean {
  const { version, resolved, integrity } = packages[path];
  const there = installed[path];
  const isPinned = Boolean(integrity) || Boolean(resolved?.startsWith("git"));
  if (!isPinned || there?.version !== version || there?.resolved !== resolved || there?.integrity !== integrity) return false;

  try {
    const found = JSON.parse(fs.readFileSync(join(root, path, FILES.PACKAGE_JSON), "utf8")) as LockedEntry;
    return found.version === version;
  } catch {
    return false;
  }
}

/**
 * Checks if npm leaves a package out on this computer: an optional one made for another system
 */
export function isForElsewhere({ optional, os, cpu }: LockedEntry): boolean {
  const fits = (list: string[] | undefined, mine: string): boolean => {
    if (!list?.length || list.includes("any")) return true;
    if (list.includes(`!${mine}`)) return false;
    return list.includes(mine) || list.every((item) => item.startsWith("!"));
  };
  return Boolean(optional) && !(fits(os, process.platform) && fits(cpu, process.arch));
}

/**
 * Finds the version of a dependency of this folder
 */
export function getLockedVersion({ packages, here }: Lockfile, name: string): string | undefined {
  const own = here && !here.startsWith("..") ? packages[`${here}/node_modules/${name}`] : undefined;
  return (own ?? packages[`node_modules/${name}`])?.version;
}
