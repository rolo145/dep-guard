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

/** Where packages come from, how safely, and what runs on the way */
const WATCHED = new Set([
  "registry", "replace-registry-host", "proxy", "https-proxy", "http-proxy", "noproxy", "no-proxy", "local-address",
  "strict-ssl", "ca", "cafile", "cert", "certfile", "key", "keyfile",
  "git", "shell", "script-shell", "node-options", "node-gyp", "editor", "viewer", "browser", "init-module",
  "userconfig", "globalconfig", "prefix", "global", "location", "cache",
  "allow-git", "allow-remote", "allow-file", "allow-directory", "allow-scripts", "dangerously-allow-all-scripts",
]);

/** A name as npm reads it: it can be in quotes, as JSON */
function readName(text: string): string {
  const name = text.trim();
  if (/^".*"$/.test(name)) {
    try {
      return String(JSON.parse(name));
    } catch {
      return name;
    }
  }
  return name.replace(/^'(.*)'$/, "$1");
}

function isWatched(name: string, value: string): boolean {
  const key = name.toLowerCase().replaceAll("_", "-").replace(/\[\]$/, "");
  if (key === "registry" || key.endsWith(":registry")) return value.replace(/^["']|["']$/g, "").replace(/\/$/, "") !== NPM_REGISTRY_URL;
  // A secret from the environment for a server the project names, or a name put together from the environment
  return WATCHED.has(key) || name.includes("${") || (name.startsWith("//") && value.includes("${"));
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
 * Finds settings in the project's .npmrc that change what the checks are worth
 *
 * @returns One line for each, without secrets
 */
export function findProjectSettings(): string[] {
  return findFiles().flatMap((file) => {
    const lines = fs.readFileSync(file, "utf8").split(/[\r\n]+/).map((line) => line.trim()).filter((line) => line && !/^[;#]/.test(line));
    return lines.flatMap((line) => {
      const at = line.indexOf("=");
      const name = readName(at === -1 ? line : line.slice(0, at));
      const value = at === -1 ? "true" : line.slice(at + 1).trim();
      if (!isWatched(name, value)) return [];
      const isSecret = /auth|password|^key$/i.test(name);
      return [`${plain(name)}=${isSecret && !value.includes("${") ? "…" : plain(value)} (${plain(path.relative(process.cwd(), file) || file)})`];
    });
  });
}
