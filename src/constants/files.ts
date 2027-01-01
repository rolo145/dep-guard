/**
 * File Path Constants
 *
 * Centralized constants for file paths used throughout the application.
 *
 * @module constants/files
 */

/**
 * Standard npm and Node.js files.
 */
export const FILES = {
  PACKAGE_JSON: "package.json",
  PACKAGE_LOCK_JSON: "package-lock.json",
  NPM_SHRINKWRAP_JSON: "npm-shrinkwrap.json",
  YARN_LOCK: "yarn.lock",
  NODE_MODULES: "node_modules",
  INSTALLED_LOCK_JSON: "node_modules/.package-lock.json",
  ALLOWLIST: "dep-guard-allowlist.json",
} as const;

/** Type for file name values */
export type FileName = (typeof FILES)[keyof typeof FILES];
