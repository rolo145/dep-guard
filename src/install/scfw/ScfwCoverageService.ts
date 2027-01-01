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
import { findLeftOut, getLockedVersion, getPackageName, getRegistryPackage, isInstalled, type Lockfile, readLockfile, readManifests } from "../../context/lockfile";
import { getSpecs } from "../../context/PackageJsonReader";
import { withCancellationHandling } from "../../errors";
import { logger } from "../../logger";
import { VersionAnalyzer } from "../../ncu/VersionAnalyzer";
import { countVulnerabilities } from "../../npq/osv";
import { runWithOutput } from "../../utils/command";
import { getSourceLimits } from "../../utils/npm";
import { plain } from "../../utils/text";
import { ERROR_ON_BLOCK, requireWorkingScfw } from "./blocking";

/**
 * Whether overrides, which can be nested, install a package under another name. "$vue" stands for what package.json says
 * about vue; a name it doesn't list can't be told.
 */
function hasAlias(value: unknown, specs: [string, string][]): boolean {
  if (typeof value === "string") {
    const text = value.trim();
    if (!text.startsWith("$")) return VersionAnalyzer.parseAlias(text) !== null;
    const meant = specs.filter(([name]) => name === text.slice(1));
    return !meant.length || meant.some(([, spec]) => VersionAnalyzer.parseAlias(spec) !== null);
  }
  return typeof value === "object" && value !== null && Object.values(value).some((inner) => hasAlias(inner, specs));
}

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
   * @param before - Newest publish date npm will accept
   * @returns The reason, null when scfw checks all of it
   * @throws PrerequisiteError when scfw would not work at all
   */
  async findGap(packageSpecs: string[] = [], before: string = this.context.cutoffIso): Promise<string | null> {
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

    const targets = this.askForTargets(packageSpecs, before);
    if (!targets) return "npm failed in the copy of the project scfw checks, for example over a local file or a private registry; scfw can fail on it too";

    if (packageSpecs.length) {
      const unseen = packageSpecs.filter((spec) => !targets.includes(spec) && !this.isThere(lockfile, spec));
      if (unseen.length) return `scfw doesn't see ${unseen.join(", ")}`;
    } else if (!targets.length && this.isAnythingMissing(lockfile)) {
      return "scfw sees nothing to install, and something is missing";
    }
    return this.findAliasGap(lockfile);
  }

  /**
   * Shows the gap, if there is one, and asks
   *
   * @returns Whether to go on
   */
  async allowGap(packageSpecs: string[], before?: string): Promise<boolean> {
    const gap = await this.findGap(packageSpecs, before);
    if (!gap) return true;

    this.showGap(gap);
    return withCancellationHandling(() => confirm({ message: "Install without scfw's check?", default: false }));
  }

  showGap(gap: string): void {
    logger.warning(`scfw can't check this for known malware and vulnerabilities: ${plain(gap)}`);
  }

  /**
   * @returns Packages scfw would check, null when npm failed for it
   */
  private askForTargets(packageSpecs: string[], before: string): string[] | null {
    const { output } = runWithOutput("scfw", [
      "--log-level", "INFO", "run", "--dry-run", ERROR_ON_BLOCK,
      "npm", "install", ...packageSpecs, "--save-exact", "--ignore-scripts", "--before", before, ...getSourceLimits(),
    ]);
    const [, list] = /Command would install: \[(.*)\]/.exec(output) ?? [];
    if (list === undefined || output.includes("results in error")) return null;
    return list.split(",").map((target) => target.trim()).filter(Boolean);
  }

  /**
   * scfw looks for the name a package is installed under. For an alias that is made up, so the real one is looked up here.
   */
  private async findAliasGap(lockfile: Lockfile): Promise<string | null> {
    const { packages, root } = lockfile;
    const leftOut = findLeftOut(lockfile);
    const locked = Object.entries(packages).flatMap(([path, entry]) => {
      if (!path.includes("node_modules/") || entry.link || leftOut.has(path) || isInstalled(lockfile, path)) return [];
      const found = getRegistryPackage(path, entry);
      return found && found.name !== getPackageName(path) ? [{ alias: getPackageName(path), ...found }] : [];
    });
    const manifests = readManifests(root);
    if (manifests.some((manifest) => hasAlias(manifest.overrides, getSpecs(manifest)))) return "overrides in package.json put packages under other names";

    // The lockfile has to hold the same package in a version that fits, or npm installs another one than is looked up here
    const loose = manifests.flatMap(getSpecs).find(([name, spec]) => {
      const alias = VersionAnalyzer.parseAlias(spec);
      if (!alias) return false;
      const path = `node_modules/${name}`;
      const found = path in packages ? getRegistryPackage(path, packages[path]) : null;
      return !(found?.name === alias.name && VersionAnalyzer.surelyFits(found.version, alias.range));
    });
    if (loose) return `${loose[0]} is another name for a package, and the lockfile doesn't say for sure which version`;

    const answers = await Promise.all(locked.map(async ({ alias, name, version }) => {
      const count = await countVulnerabilities(name, version);
      if (count === 0) return [];
      return [`${alias} is another name for ${name}@${version}, which ${count === null ? "could not be looked up" : "has known vulnerabilities"}`];
    }));
    return answers.flat()[0] ?? null;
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
