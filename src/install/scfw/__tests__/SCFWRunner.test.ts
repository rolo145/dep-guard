import { describe, it, expect, vi, beforeEach } from "vitest";
import { SCFWRunner } from "../SCFWRunner";
import { ExecutionContextFactory } from "../../../context/ExecutionContextFactory";
import { InvalidFormatError } from "../../../args/errors";

// Mock the command utility
vi.mock("../../../utils/command", () => ({
  runWithOutput: vi.fn(),
}));

import { runWithOutput } from "../../../utils/command";

const READY = { success: true, output: "Dry-run: exiting without running command." };

/** Nothing from git or other addresses that only a dependency asks for */
const LIMITS = ["--allow-git=root", "--allow-remote=root"];

describe("SCFWRunner", () => {
  const mockContext = ExecutionContextFactory.createMock({
    cutoffIso: "2024-01-01T00:00:00.000Z",
  });

  let runner: SCFWRunner;

  beforeEach(() => {
    vi.mocked(runWithOutput).mockReset();
    runner = new SCFWRunner(mockContext);
  });

  describe("install()", () => {
    it("executes scfw with correct arguments", () => {
      vi.mocked(runWithOutput).mockReturnValueOnce(READY).mockReturnValueOnce({ success: true, output: "" });

      runner.install(["chalk@5.0.0"]);

      expect(runWithOutput).toHaveBeenCalledWith("scfw", [
        "run",
        "--error-on-block",
        "npm",
        "install",
        "chalk@5.0.0",
        "--save-exact",
        "--ignore-scripts",
        "--before",
        "2024-01-01T00:00:00.000Z",
        ...LIMITS,
      ]);
    });

    it.each([
      ['chalk@5.0.0" & calc & "'],
      ["chalk@5.0.0%PATH%"],
      ["chalk&calc@5.0.0"],
      ["chalk@5.0.0\r\ncalc"],
      ["--registry=http://evil.example"],
    ])("rejects unsafe package spec %j without running scfw", (spec) => {
      expect(() => runner.install(["lodash@4.17.21", spec])).toThrow(InvalidFormatError);
      expect(runWithOutput).not.toHaveBeenCalled();
    });

    it("handles multiple packages", () => {
      vi.mocked(runWithOutput).mockReturnValueOnce(READY).mockReturnValueOnce({ success: true, output: "" });

      runner.install(["chalk@5.0.0", "lodash@4.17.21"]);

      expect(runWithOutput).toHaveBeenCalledWith("scfw", [
        "run",
        "--error-on-block",
        "npm",
        "install",
        "chalk@5.0.0",
        "lodash@4.17.21",
        "--save-exact",
        "--ignore-scripts",
        "--before",
        "2024-01-01T00:00:00.000Z",
        ...LIMITS,
      ]);
    });

    it("returns success: true and packageSpecs when command succeeds", () => {
      vi.mocked(runWithOutput).mockReturnValueOnce(READY).mockReturnValueOnce({ success: true, output: "" });

      const result = runner.install(["chalk@5.0.0"]);

      expect(result.success).toBeTruthy();
      expect(result.packageSpecs).toStrictEqual(["chalk@5.0.0"]);
    });

    it("returns success: false when scfw outputs block message (exits 0 but aborted)", () => {
      vi.mocked(runWithOutput).mockReturnValueOnce(READY).mockReturnValueOnce({
        success: true, // scfw exits 0 even when blocking
        output: "The installation request was aborted. No changes have been made.",
      });

      const result = runner.install(["lodash@4.17.21"]);

      expect(result.success).toBe(false);
      expect(result.packageSpecs).toStrictEqual(["lodash@4.17.21"]);
    });

    it.each([
      ["is older than 2.2.0 and prints its help", "usage: scfw [options] COMMAND"],
      ["does not support this npm", "[SCFW] ERROR: Unsupported npm version\n[SCFW] ERROR: Upgrade to a supported version or rerun with --allow-unsupported"],
    ])("runs no install when scfw %s, though it exits 0", (_why, output) => {
      vi.mocked(runWithOutput).mockReturnValue({ success: true, output });

      expect(() => runner.install(["lodash@4.17.21"])).toThrow("nothing was installed");
      expect(runWithOutput).toHaveBeenCalledOnce();
    });

    it.each([
      ["a known malicious package", "The installation request was blocked. No changes have been made."],
      ["an npm it does not support", "Upgrade to a supported version or rerun with --allow-unsupported to bypass verification"],
    ])("returns success: false when scfw stops on %s with exit code 0", (_what, output) => {
      vi.mocked(runWithOutput).mockReturnValueOnce(READY).mockReturnValueOnce({ success: true, output });

      expect(runner.install(["lodash@4.17.21"]).success).toBe(false);
    });

    it("returns success: false when command exits non-zero", () => {
      vi.mocked(runWithOutput).mockReturnValueOnce(READY).mockReturnValueOnce({ success: false, output: "some error" });

      const result = runner.install(["chalk@5.0.0"]);

      expect(result.success).toBeFalsy();
      expect(result.packageSpecs).toStrictEqual(["chalk@5.0.0"]);
    });
  });

  describe("installSingle()", () => {
    it("delegates to install with single package array", () => {
      vi.mocked(runWithOutput).mockReturnValueOnce(READY).mockReturnValueOnce({ success: true, output: "" });

      const result = runner.installSingle("chalk@5.0.0");

      expect(runWithOutput).toHaveBeenCalledWith("scfw", expect.arrayContaining(["chalk@5.0.0"]));
      expect(result.packageSpecs).toStrictEqual(["chalk@5.0.0"]);
    });
  });

  describe("--save-dev flag", () => {
    it("includes --save-dev flag when saveDev is true", () => {
      vi.mocked(runWithOutput).mockReturnValueOnce(READY).mockReturnValueOnce({ success: true, output: "" });

      runner.install(["typescript@5.0.0"], true);

      expect(runWithOutput).toHaveBeenCalledWith("scfw", [
        "run",
        "--error-on-block",
        "npm",
        "install",
        "typescript@5.0.0",
        "--save-exact",
        "--ignore-scripts",
        "--before",
        "2024-01-01T00:00:00.000Z",
        ...LIMITS,
        "--save-dev",
      ]);
    });

    it("says --save-prod when saveDev is false, so npm moves it out of devDependencies", () => {
      vi.mocked(runWithOutput).mockReturnValueOnce(READY).mockReturnValueOnce({ success: true, output: "" });

      runner.install(["typescript@5.0.0"], false);

      expect(runWithOutput).toHaveBeenCalledWith("scfw", [
        "run",
        "--error-on-block",
        "npm",
        "install",
        "typescript@5.0.0",
        "--save-exact",
        "--ignore-scripts",
        "--before",
        "2024-01-01T00:00:00.000Z",
        ...LIMITS,
        "--save-prod",
      ]);
    });

    it("omits --save-dev flag when saveDev is not provided", () => {
      vi.mocked(runWithOutput).mockReturnValueOnce(READY).mockReturnValueOnce({ success: true, output: "" });

      runner.install(["typescript@5.0.0"]);

      expect(runWithOutput).toHaveBeenCalledWith("scfw", [
        "run",
        "--error-on-block",
        "npm",
        "install",
        "typescript@5.0.0",
        "--save-exact",
        "--ignore-scripts",
        "--before",
        "2024-01-01T00:00:00.000Z",
        ...LIMITS,
      ]);
    });

    it("includes --save-dev flag in installSingle when saveDev is true", () => {
      vi.mocked(runWithOutput).mockReturnValueOnce(READY).mockReturnValueOnce({ success: true, output: "" });

      runner.installSingle("typescript@5.0.0", true);

      expect(runWithOutput).toHaveBeenCalledWith("scfw", expect.arrayContaining(["--save-dev"]));
    });
  });

  it("takes another date when the user accepted a newer version", () => {
    vi.mocked(runWithOutput).mockReturnValueOnce(READY).mockReturnValueOnce({ success: true, output: "" });

    runner.installSingle("vue@3.5.0", false, "2024-01-09T01:00:00.000Z");

    const args = vi.mocked(runWithOutput).mock.calls[1][1];
    expect(args[args.indexOf("--before") + 1]).toBe("2024-01-09T01:00:00.000Z");
  });
});
