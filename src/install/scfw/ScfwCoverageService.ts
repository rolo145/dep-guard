/**
 * SCFW Coverage Service
 *
 * scfw works out what would be installed in a copy of the project that holds only package.json, package-lock.json and
 * node_modules. When npm fails there, or sees something else than in the project, scfw checks nothing or too little,
 * says so only in its detailed log, and installs.
 *
 * @module install/scfw/ScfwCoverageService
 */
import fs from "fs";
import { join } from "path";
import { confirm } from "@inquirer/prompts";
import { FILES } from "../../constants/files";
import type { IExecutionContext } from "../../context/IExecutionContext";
import { findLeftOut, getLockedVersion, isInstalled, type Lockfile, readLockfile, readManifests } from "../../context/lockfile";
import { getSpecs } from "../../context/PackageJsonReader";
import { withCancellationHandling } from "../../errors";
import { logger } from "../../logger";
import { runWithOutput } from "../../utils/command";
import { ERROR_ON_BLOCK, requireWorkingScfw } from "./blocking";

/**
 * Service for finding out whether scfw sees what npm is about to install.
 */
export class ScfwCoverageService {
  private readonly context: IExecutionContext;

  constructor(context: IExecutionContext) {
    this.context = context;
  }

  /**
   * Looks for a reason why scfw can't check an install
   *
   * @param packageSpecs - Packages to install; none for everything in package.json
   * @returns The reason, null when scfw checks all of it
   * @throws PrerequisiteError when scfw would not work at all
   */
  findGap(packageSpecs: string[] = []): string | null {
    requireWorkingScfw();

    let lockfile: Lockfile;
    try {
      lockfile = readLockfile();
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }

    const { root, here } = lockfile;
    if (fs.existsSync(join(root, FILES.NPM_SHRINKWRAP_JSON))) return "scfw doesn't read npm-shrinkwrap.json";
    if (here || readManifests(root)[0]?.workspaces) return "scfw doesn't see workspaces";

    const targets = this.askForTargets(packageSpecs);
    if (!targets) return "npm failed in the copy of the project scfw checks, for example over a local file or a private registry";

    if (packageSpecs.length) {
      const unseen = packageSpecs.filter((spec) => !targets.includes(spec) && !this.isThere(lockfile, spec));
      return unseen.length ? `scfw doesn't see ${unseen.join(", ")}` : null;
    }
    return !targets.length && this.isAnythingMissing(lockfile) ? "scfw sees nothing to install, and something is missing" : null;
  }

  /**
   * Shows the gap, if there is one, and asks
   *
   * @returns Whether to go on
   */
  async allowGap(packageSpecs: string[]): Promise<boolean> {
    const gap = this.findGap(packageSpecs);
    if (!gap) return true;

    this.showGap(gap);
    return withCancellationHandling(() => confirm({ message: "Install without scfw's check?", default: false }));
  }

  showGap(gap: string): void {
    logger.warning(`scfw can't check this for known malware and vulnerabilities: ${gap}`);
  }

  /**
   * @returns Packages scfw would check, null when npm failed for it
   */
  private askForTargets(packageSpecs: string[]): string[] | null {
    const { output } = runWithOutput("scfw", [
      "--log-level", "INFO", "run", "--dry-run", ERROR_ON_BLOCK,
      "npm", "install", ...packageSpecs, "--save-exact", "--ignore-scripts", "--before", this.context.cutoffIso,
    ]);
    const [, list] = /Command would install: \[(.*)\]/.exec(output) ?? [];
    if (list === undefined || output.includes("results in error")) return null;
    return list.split(",").map((target) => target.trim()).filter(Boolean);
  }

  private isThere(lockfile: Lockfile, spec: string): boolean {
    const at = spec.lastIndexOf("@");
    const name = spec.slice(0, at);
    return getLockedVersion(lockfile, name) === spec.slice(at + 1) && isInstalled(lockfile, `node_modules/${name}`);
  }

  private isAnythingMissing(lockfile: Lockfile): boolean {
    const { packages, root } = lockfile;
    const paths = Object.keys(packages).filter((path) => path.includes("node_modules/") && !packages[path].link);
    if (!paths.length) return readManifests(root).flatMap(getSpecs).length > 0;

    const leftOut = findLeftOut(lockfile);
    // What is in no list of installed packages; those without a checksum can't be told
    return paths.some((path) => !leftOut.has(path) && !packages[path].optional && !(path in lockfile.installed));
  }
}
