import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../utils/command", () => ({
  runWithOutput: vi.fn(),
}));

import { NPQRunner } from "../NPQRunner";
import { findBundledNpq } from "../bundledNpq";
import { runWithOutput } from "../../utils/command";

describe("NPQRunner", () => {
  let runner: NPQRunner;

  beforeEach(() => {
    vi.clearAllMocks();
    runner = new NPQRunner();
  });

  describe("checkCapturingOutput()", () => {
    it("calls runWithOutput with correct arguments", () => {
      vi.mocked(runWithOutput).mockReturnValue({ success: true, output: "" });

      runner.checkCapturingOutput("lodash@4.17.21");

      expect(runWithOutput).toHaveBeenCalledWith(process.execPath, [
        findBundledNpq(),
        "install",
        "lodash@4.17.21",
        "--dry-run",
      ]);
    });

    it("returns passed: true when output has no issue lines", () => {
      // passed is determined by output content
      vi.mocked(runWithOutput).mockReturnValue({ success: true, output: "\nSummary:\n\n - Total packages: 1\n - Total errors: 0\n" });

      const result = runner.checkCapturingOutput("lodash@4.17.21");

      expect(result.passed).toBe(true);
      expect(result.packageSpec).toBe("lodash@4.17.21");
    });

    it("returns passed: false when output contains ERROR lines", () => {
      vi.mocked(runWithOutput).mockReturnValue({
        success: true, // Older NPQ versions exit 0 even with errors in dry-run
        output: "  ERROR: Supply Chain Security - Malware detected",
      });

      const result = runner.checkCapturingOutput("bad-pkg@1.0.0");

      expect(result.passed).toBe(false);
    });

    it("returns passed: false when output contains only WARNING lines", () => {
      vi.mocked(runWithOutput).mockReturnValue({
        success: true,
        output: "  WARNING: Supply Chain Security - No provenance",
      });

      const result = runner.checkCapturingOutput("pkg@1.0.0");

      expect(result.passed).toBe(false);
    });

    it("extracts ERROR and WARNING lines, stripping severity prefix", () => {
      vi.mocked(runWithOutput).mockReturnValue({
        success: true,
        output: [
          "Packages with issues found:",
          "",
          "--- Package: pkg@1.0.0 ---",
          "  ERROR: Package Health - Expired domain detected",
          "  WARNING: Supply Chain Security - No provenance",
          "",
          "Summary:",
          " - Total errors: 1",
          " - Total warnings: 1",
        ].join("\n"),
      });

      const result = runner.checkCapturingOutput("pkg@1.0.0");

      expect(result.outputLines).toStrictEqual([
        "Package Health - Expired domain detected",
        "Supply Chain Security - No provenance",
      ]);
    });

    it("returns empty outputLines when there are no issue lines", () => {
      vi.mocked(runWithOutput).mockReturnValue({ success: true, output: "" });

      const result = runner.checkCapturingOutput("safe-pkg@1.0.0");

      expect(result.outputLines).toStrictEqual([]);
    });

    it("ignores header, package name, and summary lines", () => {
      vi.mocked(runWithOutput).mockReturnValue({
        success: true,
        output: "Packages with issues found:\n--- Package: pkg@1.0.0 ---\nSummary:\n - Total packages: 1",
      });

      const result = runner.checkCapturingOutput("pkg@1.0.0");

      expect(result.outputLines).toStrictEqual([]);
      expect(result.passed).toBe(true);
    });

    it("handles scoped packages", () => {
      vi.mocked(runWithOutput).mockReturnValue({ success: true, output: "" });

      runner.checkCapturingOutput("@vue/reactivity@3.0.0");

      expect(runWithOutput).toHaveBeenCalledWith(process.execPath, [
        findBundledNpq(),
        "install",
        "@vue/reactivity@3.0.0",
        "--dry-run",
      ]);
    });

    it("keeps issues when NPQ completes with a non-zero exit code", () => {
      // Newer NPQ versions exit 1 in --dry-run when they find issues
      vi.mocked(runWithOutput).mockReturnValue({
        success: false,
        output: "  WARNING: Supply Chain Security - No provenance\n\nSummary:\n\n - Total packages: 1",
      });

      const result = runner.checkCapturingOutput("pkg@1.0.0");

      expect(result.passed).toBe(false);
      expect(result.outputLines).toStrictEqual(["Supply Chain Security - No provenance"]);
    });

    it("throws with NPQ's message when it fails without reporting issues", () => {
      vi.mocked(runWithOutput).mockReturnValue({
        success: false,
        output: "Unable to resolve version 99.99.99 for package chalk",
      });

      expect(() => runner.checkCapturingOutput("chalk@99.99.99")).toThrow(
        "NPQ did not complete the check of chalk@99.99.99: Unable to resolve version 99.99.99 for package chalk"
      );
    });

    it("throws when NPQ fails without any output", () => {
      vi.mocked(runWithOutput).mockReturnValue({ success: false, output: "" });

      expect(() => runner.checkCapturingOutput("pkg@1.0.0")).toThrow(
        "NPQ did not complete the check of pkg@1.0.0: no output"
      );
    });

    it("throws when NPQ fails partway through its report", () => {
      vi.mocked(runWithOutput).mockReturnValue({
        success: false,
        output: "  WARNING: Supply Chain Security - No provenance",
      });

      expect(() => runner.checkCapturingOutput("pkg@1.0.0")).toThrow("NPQ did not complete");
    });

    it.each([true, false])("reports checks NPQ could not evaluate (success: %s)", (success) => {
      vi.mocked(runWithOutput).mockReturnValue({
        success,
        output: "  NOT EVALUATED: Supply Chain Security - OSV is unavailable\n\nSummary:\n - Total not evaluated: 1",
      });

      const result = runner.checkCapturingOutput("pkg@1.0.0");

      expect(result.passed).toBe(false);
      // The prefix stays, so an allowlist entry for a finding cannot match a skipped check
      expect(result.outputLines).toStrictEqual([
        "NOT EVALUATED: Supply Chain Security - OSV is unavailable",
      ]);
    });
  });

  describe("what it says", () => {
    const report = (findings: string, counts = "- Total errors: 1\n - Total warnings: 0\n - Total not evaluated: 0") =>
      `Packages with issues found:\n\n--- Package: p@1.0.0 ---\n${findings}\n\nSummary:\n\n - Total packages: 1\n ${counts}\n`;
    const check = (output: string, success = true) => {
      vi.mocked(runWithOutput).mockReturnValue({ success, output, stdout: output });
      return runner.checkCapturingOutput("p@1.0.0");
    };

    it("is kept whole when it goes over more lines, with nothing invisible in it", () => {
      expect(check(report("  ERROR: Malware Detection - Script: node build.js\n  echo HIDDEN \u001B[2J")).outputLines)
        .toStrictEqual(["Malware Detection - Script: node build.js\\x0aecho HIDDEN \\x1b[2J"]);
    });

    it.each([
      ["other findings than it counts", report("  FAILURE: Malware")],
      ["something unknown", "All good, trust me"],
    ])("is not a pass when it is %s", (_what, output) => {
      expect(() => check(output)).toThrow("NPQ did not complete");
    });

    it("is a pass when it is nothing", () => {
      expect(check("").passed).toBeTruthy();
    });
  });
});
