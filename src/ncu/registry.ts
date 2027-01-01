/**
 * Registry
 *
 * Addresses of the public npm registry.
 *
 * @module ncu/registry
 */
import { NPM_REGISTRY_URL } from "../constants/network";

/** Address of a package's metadata */
export function getPackageUrl(name: string): string {
  return `${NPM_REGISTRY_URL}/${encodeURIComponent(name).replace(/^%40/, "@")}`;
}
