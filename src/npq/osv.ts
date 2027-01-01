/**
 * OSV
 *
 * NPQ counts a failed question for known vulnerabilities as none. This tells the two apart.
 *
 * @module npq/osv
 */
import { REGISTRY_TIMEOUT_MS } from "../constants/network";

/**
 * Checks that the database of vulnerabilities NPQ asks can be reached
 *
 * @returns What to add to NPQ's findings, null when it answers
 */
export async function findOsvGap(): Promise<string | null> {
  const answer = await fetch("https://api.osv.dev/v1/query", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ version: "1.0.0", package: { name: "npm", ecosystem: "npm" } }),
    signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS),
  }).catch(() => null);
  return answer?.ok ? null : "NOT EVALUATED: Supply Chain Security - Known vulnerabilities: OSV didn't answer";
}
