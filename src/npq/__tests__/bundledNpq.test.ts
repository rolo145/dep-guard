import { spawnSync } from "child_process";
import { createRequire } from "module";
import { describe, it, expect } from "vitest";
import { findBundledNpq } from "../bundledNpq";

describe("findBundledNpq()", () => {
  it("finds the npq dep-guard depends on, whatever is on PATH", () => {
    const { version } = createRequire(import.meta.url)("npq/package.json") as { version: string };

    const { stdout } = spawnSync(process.execPath, [findBundledNpq(), "--version"], { encoding: "utf8", env: { PATH: "" } });

    expect(stdout.trim()).toBe(version);
  });
});
