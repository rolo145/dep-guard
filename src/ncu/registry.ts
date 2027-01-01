/**
 * Registry
 *
 * Small questions to the public npm registry.
 *
 * @module ncu/registry
 */
import { NPM_REGISTRY_URL, REGISTRY_TIMEOUT_MS } from "../constants/network";
import { RegistryError } from "./errors";

/** Address of a package's metadata */
export function getPackageUrl(name: string): string {
  return `${NPM_REGISTRY_URL}/${encodeURIComponent(name).replace(/^%40/, "@")}`;
}

/**
 * Stops when the registry can't be reached
 *
 * @param packageName - Any package to ask for; that it is not there is an answer too
 * @throws RegistryError when there is no answer
 */
export async function requireRegistry(packageName: string): Promise<void> {
  const answer = await fetch(getPackageUrl(packageName), { method: "HEAD", signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS) })
    .catch(() => null);

  if (!answer || answer.status >= 500) {
    throw new RegistryError(packageName, "The npm registry didn't answer, so it isn't known whether there are updates");
  }
}
