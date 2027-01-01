/**
 * Registry
 *
 * Small questions to the public npm registry.
 *
 * @module ncu/registry
 */
import { NPM_REGISTRY_URL, REGISTRY_TIMEOUT_MS } from "../constants/network";
import { runWithOutput } from "../utils/command";
import { RegistryError } from "./errors";

/** Address of a package's metadata */
export function getPackageUrl(name: string): string {
  return `${NPM_REGISTRY_URL}/${encodeURIComponent(name).replace(/^%40/, "@")}`;
}

/**
 * Stops when the registry can't be reached
 *
 * Asks through npm: it knows the registry of the project, its sign-in and a proxy.
 *
 * @param packageName - Any package to ask for; that it is not there is an answer too
 * @throws RegistryError when there is no answer
 */
export function requireRegistry(packageName: string): void {
  const limits = ["--fetch-retries=0", `--fetch-timeout=${REGISTRY_TIMEOUT_MS}`];
  const { success, output } = runWithOutput("npm", ["view", packageName, "version", ...limits]);

  if (!success && !/\bE404\b/.test(output)) {
    throw new RegistryError(packageName, "The npm registry didn't answer, so it isn't known whether there are updates");
  }
}
