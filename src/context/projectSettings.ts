/**
 * Project Settings
 *
 * A project's .npmrc can send npm, NPQ and scfw to another server, or name a program to run. Everything dep-guard checks
 * would then be about something else, so these settings are looked for before npm is started for the first time.
 *
 * @module context/projectSettings
 */
import fs from "fs";
import os from "os";
import path from "path";
import { NPM_REGISTRY_URL } from "../constants/network";
import { plain } from "../utils/text";

/**
 * Settings that change neither where packages come from, nor which ones, nor what runs. Everything else is asked about:
 * scfw doesn't see these files at all, so even a setting that only changes versions makes it check something else.
 */
const HARMLESS = new Set([
  "access", "audit", "audit-level", "color", "commit-hooks", "description", "engine-strict", "fetch-retries", "fetch-retry-factor",
  "fetch-retry-maxtimeout", "fetch-retry-mintimeout", "fetch-timeout", "foreground-scripts", "fund", "git-tag-version", "heading",
  "if-present", "init-author-email", "init-author-name", "init-author-url", "init-license", "init-private", "init-type", "init-version",
  "json", "loglevel", "logs-max", "long", "maxsockets", "message", "min-release-age", "prefer-offline", "prefer-online", "progress",
  "provenance", "save", "save-bundle", "save-dev", "save-exact", "save-optional", "save-peer", "save-prefix", "save-prod",
  "sign-git-commit", "sign-git-tag", "tag-version-prefix", "timing", "unicode", "update-notifier", "usage", "yes",
  // Only pnpm knows these
  "auto-install-peers", "dedupe-peer-dependents", "hoist", "hoist-pattern", "link-workspace-packages", "modules-dir", "node-linker",
  "prefer-workspace-packages", "public-hoist-pattern", "resolution-mode", "shamefully-hoist", "side-effects-cache",
  "strict-peer-dependencies", "virtual-store-dir",
]);

/** A name written plainly. npm also takes names in quotes, in code, or cut by ";" and "#", and those have to be seen. */
const PLAIN_NAME = /^[a-z]+(?:-[a-z]+)*(?:\[\])?$/;

function isHarmless(name: string, value: string): boolean {
  if (name === "registry") return value.replace(/\s*[;#].*$/, "").replace(/\/$/, "") === NPM_REGISTRY_URL;
  // Scripts of packages are always off here, so only turning them on would be something new
  if (name === "ignore-scripts") return value === "true";
  return PLAIN_NAME.test(name) && HARMLESS.has(name.replace("[]", "")) && !value.includes("${");
}

/**
 * Finds the .npmrc files of the project: npm reads the one beside the package.json of this folder or of the whole workspace
 */
function findFiles(): string[] {
  const files: string[] = [];
  for (let folder = process.cwd(); folder !== os.homedir(); folder = path.dirname(folder)) {
    const isProject = folder === process.cwd() || fs.existsSync(path.join(folder, "package.json"));
    if (isProject && fs.existsSync(path.join(folder, ".npmrc"))) files.push(path.join(folder, ".npmrc"));
    if (folder === path.dirname(folder)) break;
  }
  return files;
}

/**
 * Finds settings in the project's .npmrc that can change what the checks are worth
 *
 * @returns One line for each, without secrets
 */
export function findProjectSettings(): string[] {
  return findFiles().flatMap((file) => {
    const lines = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").split(/[\r\n]+/).map((line) => line.trim()).filter((line) => line && !/^[;#]/.test(line));
    return lines.flatMap((line) => {
      const at = line.indexOf("=");
      const name = (at === -1 ? line : line.slice(0, at)).trim();
      const value = at === -1 ? "true" : line.slice(at + 1).trim();
      if (isHarmless(name, value)) return [];
      const isSecret = /auth|password|key/i.test(name);
      return [`${plain(name)}=${isSecret && !value.includes("${") ? "…" : plain(value)} (${plain(path.relative(process.cwd(), file) || file)})`];
    });
  });
}
