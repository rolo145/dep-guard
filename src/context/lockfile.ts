/**
 * Lockfile
 *
 * Reads what npm has locked.
 *
 * @module context/lockfile
 */
import fs from "fs";
import { FILES } from "../constants/files";

/** One package in the lockfile, as npm writes it */
export interface LockedEntry {
  name?: string;
  version?: string;
  /** Where it is downloaded from */
  resolved?: string;
  /** A folder of this project */
  link?: boolean;
  /** Comes inside another package */
  inBundle?: boolean;
}

/**
 * Reads the packages of the lockfile npm would use
 *
 * @returns Packages by their path ("node_modules/vue"), null without a lockfile
 * @throws Error when it can't be read, or is from npm 6 and older, which has no such list
 */
export function readLockedPackages(): Record<string, LockedEntry> | null {
  const path = [FILES.NPM_SHRINKWRAP_JSON, FILES.PACKAGE_LOCK_JSON].find((file) => fs.existsSync(file));
  if (!path) return null;

  let packages: Record<string, LockedEntry> | undefined;
  try {
    ({ packages } = JSON.parse(fs.readFileSync(path, "utf8")) as { packages?: Record<string, LockedEntry> });
  } catch {
    throw new Error(`Could not read ${path}`);
  }
  if (!packages) throw new Error(`${path} is in the old format of npm 6`);
  return packages;
}
