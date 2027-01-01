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
import { NPM_REGISTRY_URL } from "../constants/network";
import { askNpm, hasNpmSetting } from "../utils/npm";
import type { PackageJson } from "./PackageJsonReader";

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
 * @returns No packages when there is neither, so npm looks everything up
 * @throws Error when it can't be read, or is from npm 6 and older, which has no list of packages
 */
export function readLockfile(): Lockfile {
  const root = findRoot();
  const find = (names: string[]): string | undefined => names.find((name) => fs.existsSync(join(root, name)));
  const own = find([FILES.NPM_SHRINKWRAP_JSON, FILES.PACKAGE_LOCK_JSON]);
  if (!own && find([FILES.YARN_LOCK])) throw new Error("there is no package-lock.json, and npm takes versions and addresses from yarn.lock");

  const file = own ?? find([FILES.INSTALLED_LOCK_JSON]);
  if (!file && find([FILES.NODE_MODULES])) throw new Error("there is no package-lock.json, and node_modules doesn't say what npm put there");

  const here = relative(root, process.cwd()).replaceAll("\\", "/");
  return { packages: file ? readPackages(root, file) : {}, installed: readInstalled(root), root, here };
}

/**
 * Reads the package.json of the project and of its workspaces
 */
export function readManifests(root: string): PackageJson[] {
  const read = (folder: string): PackageJson[] => {
    try {
      return [JSON.parse(fs.readFileSync(join(folder, FILES.PACKAGE_JSON), "utf8")) as PackageJson];
    } catch {
      return [];
    }
  };
  const [project] = read(root);
  const { workspaces } = (project ?? {}) as { workspaces?: string[] | { packages?: string[] } };
  const patterns = (Array.isArray(workspaces) ? workspaces : workspaces?.packages ?? []).filter((pattern) => !pattern.startsWith("!"));
  const folders = patterns.length ? fs.globSync(patterns, { cwd: root, exclude: (name) => String(name).endsWith("node_modules") }) : [];
  return [...project ? [project] : [], ...folders.flatMap((folder) => read(join(root, folder)))];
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

/** Ends with the folder of one package, which can be in a scope */
const PACKAGE_PATH = /(?:^|\/)node_modules\/(?:@[^/]+\/)?[^/@][^/]*$/;

/**
 * Finds what npm leaves out on this computer: optional packages for another system, and what is inside them
 *
 * Not what only they need elsewhere in the tree: a package that is just being added could need it too.
 *
 * @returns Paths of the packages; none when settings make npm install for another system or regardless of it
 */
export function findLeftOut({ packages }: Lockfile): Set<string> {
  // Only the path of a package: an entry named "node_modules" would hide everything.
  const others = Object.keys(packages).filter((path) => PACKAGE_PATH.test(path) && isForOtherSystem(packages[path]));
  if (!others.length || hasNpmSetting(["os", "cpu", "libc", "force"])) return new Set();

  return new Set(Object.keys(packages).filter((path) => others.some((other) => path === other || (packages[path].optional && path.startsWith(`${other}/`)))));
}

/**
 * Finds the version of a dependency of this folder
 */
export function getLockedVersion({ packages, here }: Lockfile, name: string): string | undefined {
  const own = here ? packages[`${here}/node_modules/${name}`] : undefined;
  return (own ?? packages[`node_modules/${name}`])?.version;
}

/** The address of a published version, which nothing may follow: "/@vue/reactivity/-/reactivity-3.5.0.tgz" */
const TARBALL = /^\/((?:@[\w.~-]+\/)?([\w.~-]+))\/-\/([\w.~-]+)-(\d+\.\d+\.\d+(?:-[\w.-]+)?)\.tgz$/;

/** A version and not a tag, a range or an address */
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/;

const PACKAGE = /^(?:@[\w.~-]+\/)?[\w.~-]+$/;

/** The name a package is installed under */
export function getPackageName(path: string): string {
  return path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
}

/**
 * Reads what will be downloaded from the address, which is what npm goes by; the names beside it are only labels.
 *
 * @returns Null when it isn't exactly an address of a version in the public registry
 */
export function getRegistryPackage(path: string, { name, version, resolved }: LockedEntry): { name: string; version: string } | null {
  if (!resolved) {
    // npm can leave addresses out (omit-lockfile-registry-resolved)
    const found = name ?? getPackageName(path);
    return PACKAGE.test(found) && EXACT_VERSION.test(version ?? "") ? { name: found, version: version! } : null;
  }
  if (!URL.canParse(resolved)) return null;

  const { origin, username, pathname, search, hash } = new URL(resolved);
  const [, wanted, last, file, found] = TARBALL.exec(pathname.replace(/%2f/gi, "/")) ?? [];
  return origin === NPM_REGISTRY_URL && !username && !search && !hash && wanted && file === last ? { name: wanted, version: found } : null;
}
