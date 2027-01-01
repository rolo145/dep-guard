/**
 * Lockfile
 *
 * Reads what npm has locked.
 *
 * @module context/lockfile
 */
import fs from "fs";
import { isAbsolute, join, relative } from "path";
import { FILES } from "../constants/files";
import { askNpm, hasNpmSetting } from "../utils/npm";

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
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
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
 *
 * @throws Error when npm doesn't name a folder this one is in: looking elsewhere would find no lockfile and look fine
 */
function findRoot(): string {
  const root = askNpm(["prefix"]);
  const here = root && isAbsolute(root) ? relative(root, process.cwd()) : "..";
  if (!root || here.startsWith("..") || isAbsolute(here)) throw new Error("npm didn't say which folder the project is in");
  return root;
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

/** A git address with the whole commit; a branch could be something else tomorrow */
const COMMIT = /^git.*#[\da-f]{40}$/;

/**
 * Checks if a locked package is in node_modules already, so npm brings nothing new for it
 *
 * The list in node_modules is only a file and can say anything, so the package has to be there too, and the contents
 * have to be pinned by a checksum or a commit, or to come inside a package that is.
 */
export function isInstalled(lockfile: Lockfile, path: string): boolean {
  const { packages, installed, root } = lockfile;
  const { version, resolved, integrity } = packages[path];
  const there = installed[path];
  if (!there || there.version !== version || there.resolved !== resolved || there.integrity !== integrity) return false;

  const above = path.slice(0, path.lastIndexOf("/node_modules/"));
  const isPinned = Boolean(integrity) || COMMIT.test(resolved ?? "") ||
    (!resolved && path.includes("/node_modules/") && above.includes("node_modules/") && above in packages && isInstalled(lockfile, above));
  if (!isPinned) return false;

  try {
    const found = JSON.parse(fs.readFileSync(join(root, path, FILES.PACKAGE_JSON), "utf8")) as LockedEntry;
    return found.version === version;
  } catch {
    return false;
  }
}

/**
 * Checks if a package is optional and made for another system than this one
 */
function isForOtherSystem({ optional, os, cpu }: LockedEntry): boolean {
  const fits = (list: string[] | undefined, mine: string): boolean => {
    if (!list?.length || list.includes("any")) return true;
    if (list.includes(`!${mine}`)) return false;
    return list.includes(mine) || list.every((item) => item.startsWith("!"));
  };
  return Boolean(optional) && !(fits(os, process.platform) && fits(cpu, process.arch));
}

/**
 * Finds what npm leaves out on this computer: optional packages for another system, and what only those need
 *
 * @returns Paths of the packages; none when settings make npm install for another system or regardless of it
 */
export function findLeftOut({ packages }: Lockfile): Set<string> {
  const leftOut = new Set(Object.keys(packages).filter((path) => isForOtherSystem(packages[path])));
  if (!leftOut.size || hasNpmSetting(["os", "cpu", "libc", "force"])) return new Set();

  const needs = (path: string): string[] => {
    const { dependencies, devDependencies, optionalDependencies, peerDependencies } = packages[path];
    return Object.keys({ ...dependencies, ...devDependencies, ...optionalDependencies, ...peerDependencies });
  };
  const waiting = Object.keys(packages).filter((path) => packages[path].optional && !leftOut.has(path));

  for (let isDone = false; !isDone;) {
    const needed = new Set(Object.keys(packages).filter((path) => !leftOut.has(path)).flatMap(needs));
    const more = waiting.filter((path) => !leftOut.has(path) && (
      [...leftOut].some((other) => path.startsWith(`${other}/`)) ||
      !needed.has(path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length))
    ));
    more.forEach((path) => leftOut.add(path));
    isDone = more.length === 0;
  }
  return leftOut;
}

/**
 * Finds the version of a dependency of this folder
 */
export function getLockedVersion({ packages, here }: Lockfile, name: string): string | undefined {
  const own = here ? packages[`${here}/node_modules/${name}`] : undefined;
  return (own ?? packages[`node_modules/${name}`])?.version;
}
