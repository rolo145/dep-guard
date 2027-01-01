import spawn from "cross-spawn";
import { describe, expect, it, vi } from "vitest";
import { allowOtherSources, askNpm, getSourceLimits, hasNpmSetting } from "../npm";

vi.mock("../programs", () => ({ findProgram: (name: string) => name, getSafeEnv: () => ({}) }));

vi.mock("cross-spawn", () => ({ default: { sync: vi.fn() } }));
const answer = (stdout: string, status = 0): void => {
  vi.mocked(spawn.sync).mockReturnValue({ status, stdout, stderr: "npm warn Unknown project config" } as never);
};

describe("askNpm()", () => {
  it("gives the answer without warnings", () => {
    answer("/project\n");

    expect(askNpm(["prefix"])).toBe("/project");
  });

  it("gives null when npm fails", () => {
    answer("", 1);

    expect(askNpm(["prefix"])).toBeNull();
  });
});

describe("hasNpmSetting()", () => {
  it.each([
    [["os", "force"], "os=null\nforce=false", false],
    [["os", "force"], "os=linux\nforce=false", true],
    [["os", "force"], "os=null\nforce=true", true],
    [["min-release-age"], "null", false],
    [["min-release-age"], "30", true],
  ])("reads %j from %j", (names, stdout, expected) => {
    answer(stdout);

    expect(hasNpmSetting(names)).toBe(expected);
  });

  it("doesn't take silence for no", () => {
    answer("", 1);

    expect(hasNpmSetting(["os"])).toBeTruthy();
  });
});

it("lets npm take packages a dependency wants from elsewhere only after a Yes", () => {
  expect(getSourceLimits()).toStrictEqual(["--allow-git=root", "--allow-remote=root"]);

  allowOtherSources();

  expect(getSourceLimits()).toStrictEqual([]);
});
