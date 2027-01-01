/**
 * OSV
 *
 * The database of known vulnerabilities. NPQ counts a question it got no answer to as no vulnerabilities, so dep-guard
 * asks too.
 *
 * @module npq/osv
 */
import { REGISTRY_TIMEOUT_MS } from "../constants/network";

/**
 * Asks how many vulnerabilities of a version are known
 *
 * @returns Null without an answer
 */
export async function countVulnerabilities(name: string, version: string): Promise<number | null> {
  try {
    const answer = await fetch("https://api.osv.dev/v1/query", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ version, package: { name, ecosystem: "npm" } }),
      signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS),
    });
    if (!answer.ok) return null;
    const { vulns = [] } = await answer.json() as { vulns?: unknown[] };
    return vulns.length;
  } catch {
    return null;
  }
}

const NPQ_ANSWER = /^Supply Chain Security - (?:\d+ vulnerabilities found by OSV for|Malicious package found:) [^ ]+$/;

/**
 * Finds what NPQ's findings miss about known vulnerabilities
 *
 * @param packageSpec - Name and version
 * @param findings - What NPQ found
 * @returns What to add, null when nothing is missing
 */
export async function findOsvGap(packageSpec: string, findings: readonly string[]): Promise<string | null> {
  const at = packageSpec.lastIndexOf("@");
  const name = packageSpec.slice(0, at);
  // Only NPQ's own words: others come from the package, which could talk about vulnerabilities to keep them out
  if (findings.some((finding) => NPQ_ANSWER.test(finding) && finding.endsWith(` ${name}`))) return null;

  const count = await countVulnerabilities(name, packageSpec.slice(at + 1));
  if (count === null) return "NOT EVALUATED: Supply Chain Security - Known vulnerabilities: OSV didn't answer";
  return count ? `Supply Chain Security - ${count} vulnerabilities found by OSV for ${name}` : null;
}
