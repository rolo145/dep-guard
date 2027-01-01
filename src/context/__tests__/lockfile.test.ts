import fs from "fs";
import { join, relative } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getLockedVersion, readLockfile } from "../lockfile";

const { npm } = vi.hoisted(() => ({ npm: { root: "" } }));
vi.mock("../../utils/command", () => ({ runWithOutput: () => ({ success: Boolean(npm.root), output: npm.root }) }));

const give = (files: Record<string, string>): void => {
  const at = (path: unknown): string | undefined => files[relative(npm.root, String(path)).replaceAll("\\", "/")];
  vi.spyOn(fs, "existsSync").mockImplementation((path) => at(path) !== undefined);
  vi.spyOn(fs, "readFileSync").mockImplementation((path) => at(path)!);
};
const lock = (version: string): string => JSON.stringify({ packages: { "node_modules/vue": { version } } });
const vue = (): string | undefined => getLockedVersion(readLockfile()!, "vue");

describe("readLockfile()", () => {
  beforeEach(() => {
    npm.root = process.cwd();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads the file npm uses", () => {
    give({ "package-lock.json": lock("1.0.0"), "npm-shrinkwrap.json": lock("2.0.0") });

    expect(vue()).toBe("2.0.0");
  });

  it("finds the one of the whole project from a workspace, where a package can have its own version", () => {
    npm.root = join(process.cwd(), "..", "..");
    const here = relative(npm.root, process.cwd()).replaceAll("\\", "/");
    const packages = { "node_modules/vue": { version: "1.0.0" }, [`${here}/node_modules/vue`]: { version: "3.0.0" }, "node_modules/vite": { version: "8.0.0" } };
    give({ "package-lock.json": JSON.stringify({ packages }) });

    expect(vue()).toBe("3.0.0");
    expect(getLockedVersion(readLockfile()!, "vite")).toBe("8.0.0");
  });

  it("goes by what is installed when there is no lockfile, as npm does", () => {
    give({ "node_modules": "", "node_modules/.package-lock.json": lock("3.0.0") });

    expect(vue()).toBe("3.0.0");
  });

  it("gives null only when there is nothing installed either", () => {
    give({});
    expect(readLockfile()).toBeNull();

    give({ node_modules: "" });
    expect(() => readLockfile()).toThrow("there is no package-lock.json");
  });

  it.each([["broken", "{", "could not read"], ["from npm 6", "{\"dependencies\":{}}", "old format"]])("refuses one that is %s", (_what, content, message) => {
    give({ "package-lock.json": content });

    expect(() => readLockfile()).toThrow(message);
  });

  it("says what is installed, and nothing when that isn't known", () => {
    give({ "package-lock.json": lock("1.0.0"), "node_modules/.package-lock.json": lock("0.9.0") });
    expect(readLockfile()!.installed).toStrictEqual({ "node_modules/vue": { version: "0.9.0" } });

    give({ "package-lock.json": lock("1.0.0"), "node_modules/.package-lock.json": "{" });
    expect(readLockfile()!.installed).toStrictEqual({});
  });
});
