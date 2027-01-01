import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { countVulnerabilities, findOsvGap } from "../osv";

const answer = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", answer);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("counts what is known, and doesn't take silence for nothing", async () => {
  answer.mockResolvedValue({ ok: true, json: async () => ({ vulns: [{}, {}] }) });
  expect(await countVulnerabilities("lodash", "4.17.15")).toBe(2);
  expect(JSON.parse(answer.mock.lastCall![1].body)).toStrictEqual({ version: "4.17.15", package: { name: "lodash", ecosystem: "npm" } });

  answer.mockResolvedValue({ ok: true, json: async () => ({}) });
  expect(await countVulnerabilities("ms", "2.1.3")).toBe(0);
  answer.mockResolvedValue({ ok: false, status: 429 });
  expect(await countVulnerabilities("ms", "2.1.3")).toBeNull();
  answer.mockRejectedValue(new TypeError("fetch failed"));
  expect(await countVulnerabilities("ms", "2.1.3")).toBeNull();
});

it("adds what NPQ lost", async () => {
  answer.mockResolvedValue({ ok: true, json: async () => ({ vulns: [{}, {}] }) });
  expect(await findOsvGap("@a/b@1.0.0", ["Package Health - old"])).toBe("Supply Chain Security - 2 vulnerabilities found by OSV for @a/b");
  expect(await findOsvGap("@a/b@1.0.0", ["Supply Chain Security - 2 vulnerabilities found by OSV for @a/b"])).toBeNull();

  answer.mockResolvedValue({ ok: false, status: 429 });
  expect(await findOsvGap("@a/b@1.0.0", [])).toContain("NOT EVALUATED");
});

it("isn't talked out of asking by what the package says about itself", async () => {
  answer.mockResolvedValue({ ok: true, json: async () => ({ vulns: [{}] }) });

  for (const finding of ["Package Health - Deprecated: fixes vulnerabilities", "Package Health - Deprecated: 2 vulnerabilities found by OSV for b", "Supply Chain Security - 2 vulnerabilities found by OSV for other"]) {
    expect(await findOsvGap("b@1.0.0", [finding])).toContain("1 vulnerabilities");
  }
});
