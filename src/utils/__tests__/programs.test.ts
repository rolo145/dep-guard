import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { findProgram, getSafeEnv } from "../programs";

let base: string;
const put = (folder: string): string => {
  const ending = process.platform === "win32" ? ".cmd" : "";
  fs.mkdirSync(path.join(base, folder), { recursive: true });
  fs.writeFileSync(path.join(base, folder, `scfw${ending}`), "", { mode: 0o755 });
  return path.join(base, folder);
};
const use = (...folders: string[]): void => {
  vi.stubEnv("PATH", folders.join(path.delimiter));
};

beforeEach(() => {
  base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "dep-guard-"));
  fs.mkdirSync(path.join(base, "project"));
  vi.spyOn(process, "cwd").mockReturnValue(path.join(base, "project"));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(base, { recursive: true });
});

it("finds a program on PATH, but not one the project brings", () => {
  const [own, above, tools] = [put("project/bin"), put("node_modules/.bin"), put("tools")];

  use(".", "", "bin", own, above, tools);
  expect(path.dirname(findProgram("scfw")!)).toBe(tools);
  expect(getSafeEnv().PATH).toBe(tools);

  use(own, above);
  expect(findProgram("scfw")).toBeNull();
});

it("finds what is in the home folder also when that is where it runs", () => {
  const tools = put("project/.local/bin");
  vi.spyOn(os, "homedir").mockReturnValue(path.join(base, "project"));

  use(tools);

  expect(path.dirname(findProgram("scfw")!)).toBe(tools);
});

it("leaves the rest of the environment as it is", () => {
  vi.stubEnv("DEP_GUARD_TEST", "1");

  expect(getSafeEnv()).toMatchObject({ DEP_GUARD_TEST: "1", NoDefaultCurrentDirectoryInExePath: "1" });
});

it("doesn't take one from the project over a link or from a workspace", { skip: process.platform === "win32" }, () => {
  const [inside, tools] = [put("project/tools"), put("tools")];
  fs.symlinkSync(inside, path.join(base, "linked"));
  fs.mkdirSync(path.join(base, "linked-file"));
  fs.symlinkSync(path.join(inside, "scfw"), path.join(base, "linked-file/scfw"));
  fs.writeFileSync(path.join(base, "project/package.json"), "{}");
  fs.mkdirSync(path.join(base, "project/packages/a"), { recursive: true });

  for (const cwd of ["project", "project/packages/a"]) {
    vi.mocked(process.cwd).mockReturnValue(path.join(base, cwd));
    use(path.join(base, "linked"), path.join(base, "linked-file"), inside, tools);
    expect(path.dirname(findProgram("scfw")!)).toBe(tools);
    // scfw looks for npm itself, so it must not see those folders either
    expect(getSafeEnv().PATH).toBe(tools);
  }
});

it("still knows the project when a folder above the home folder looks like one", () => {
  const [inside, tools] = [put("project/tools"), put("tools")];
  fs.writeFileSync(path.join(base, "package.json"), "{}");
  fs.mkdirSync(path.join(base, "home"));
  vi.spyOn(os, "homedir").mockReturnValue(path.join(base, "home"));

  use(inside, tools);

  expect(path.dirname(findProgram("scfw")!)).toBe(tools);
});
