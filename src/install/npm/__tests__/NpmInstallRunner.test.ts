import { describe, it, expect, vi, beforeEach } from "vitest";
import { NpmInstallRunner } from "../NpmInstallRunner";
import { ExecutionContextFactory } from "../../../context/ExecutionContextFactory";
import { InvalidFormatError } from "../../../args/errors";

// Mock the command utility
vi.mock("../../../utils/command", () => ({
  tryRunCommand: vi.fn(),
}));

import { tryRunCommand } from "../../../utils/command";

/** Nothing from git or other addresses that only a dependency asks for */
const LIMITS = ["--allow-git=root", "--allow-remote=root"];

describe("NpmInstallRunner", () => {
  const mockContext = ExecutionContextFactory.createMock({
    cutoffIso: "2024-01-01T00:00:00.000Z",
  });

  let runner: NpmInstallRunner;

  beforeEach(() => {
    vi.clearAllMocks();
    runner = new NpmInstallRunner(mockContext);
  });

  describe("install()", () => {
    it("executes npm install with correct arguments", () => {
      vi.mocked(tryRunCommand).mockReturnValue(true);

      runner.install(["chalk@5.0.0"]);

      expect(tryRunCommand).toHaveBeenCalledWith("npm", [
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
    ])("rejects unsafe package spec %j without running npm", (spec) => {
      expect(() => runner.install(["lodash@4.17.21", spec])).toThrow(InvalidFormatError);
      expect(tryRunCommand).not.toHaveBeenCalled();
    });

    it("handles multiple packages", () => {
      vi.mocked(tryRunCommand).mockReturnValue(true);

      runner.install(["chalk@5.0.0", "lodash@4.17.21"]);

      expect(tryRunCommand).toHaveBeenCalledWith("npm", [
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
      vi.mocked(tryRunCommand).mockReturnValue(true);

      const result = runner.install(["chalk@5.0.0"]);

      expect(result.success).toBeTruthy();
      expect(result.packageSpecs).toStrictEqual(["chalk@5.0.0"]);
    });

    it("returns success: false when command fails", () => {
      vi.mocked(tryRunCommand).mockReturnValue(false);

      const result = runner.install(["chalk@5.0.0"]);

      expect(result.success).toBeFalsy();
      expect(result.packageSpecs).toStrictEqual(["chalk@5.0.0"]);
    });
  });

  describe("installSingle()", () => {
    it("delegates to install with single package array", () => {
      vi.mocked(tryRunCommand).mockReturnValue(true);

      const result = runner.installSingle("chalk@5.0.0");

      expect(tryRunCommand).toHaveBeenCalledWith("npm", expect.arrayContaining(["chalk@5.0.0"]));
      expect(result.packageSpecs).toStrictEqual(["chalk@5.0.0"]);
    });
  });

  describe("--save-dev flag", () => {
    it("includes --save-dev flag when saveDev is true", () => {
      vi.mocked(tryRunCommand).mockReturnValue(true);

      runner.install(["typescript@5.0.0"], true);

      expect(tryRunCommand).toHaveBeenCalledWith("npm", [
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
      vi.mocked(tryRunCommand).mockReturnValue(true);

      runner.install(["typescript@5.0.0"], false);

      expect(tryRunCommand).toHaveBeenCalledWith("npm", [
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
      vi.mocked(tryRunCommand).mockReturnValue(true);

      runner.install(["typescript@5.0.0"]);

      expect(tryRunCommand).toHaveBeenCalledWith("npm", [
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
      vi.mocked(tryRunCommand).mockReturnValue(true);

      runner.installSingle("typescript@5.0.0", true);

      expect(tryRunCommand).toHaveBeenCalledWith("npm", expect.arrayContaining(["--save-dev"]));
    });
  });

  it("takes another date when the user accepted a newer version", () => {
    vi.mocked(tryRunCommand).mockReturnValue(true);

    runner.installSingle("vue@3.5.0", false, "2024-01-09T01:00:00.000Z");

    const args = vi.mocked(tryRunCommand).mock.calls[0][1];
    expect(args[args.indexOf("--before") + 1]).toBe("2024-01-09T01:00:00.000Z");
  });
});
