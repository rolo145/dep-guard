import fs from "fs";
import { join, relative } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getLockedVersion, isForElsewhere, isInstalled, readLockfile } from "../lockfile";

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

  describe("isInstalled()", () => {
    const vue = { version: "1.0.0", resolved: "https://registry.npmjs.org/vue/-/vue-1.0.0.tgz", integrity: "sha512-a" };
    const check = (locked: object, listed: object, onDisk?: object): boolean => {
      const file = (entry: object): string => JSON.stringify({ packages: { "node_modules/vue": entry } });
      give({
        "package-lock.json": file(locked),
        "node_modules/.package-lock.json": file(listed),
        ...onDisk ? { "node_modules/vue/package.json": JSON.stringify(onDisk) } : {},
      });
      return isInstalled(readLockfile()!, "node_modules/vue");
    };

    it("is true for exactly the locked package", () => {
      expect(check(vue, vue, vue)).toBeTruthy();
      const fork = { version: "1.0.0", resolved: "git+ssh://git@github.com/me/vue.git#abc" };
      expect(check(fork, fork, fork)).toBeTruthy();
    });

    it.each([
      ["another version", { ...vue, version: "0.9.0" }, vue],
      ["another address", { ...vue, resolved: "https://example.com/vue.tgz" }, vue],
      ["other contents", { ...vue, integrity: "sha512-b" }, vue],
      ["a package that is only on the list", vue, undefined],
      ["another version on the disk", vue, { version: "0.9.0" }],
    ])("is false for %s", (_what, listed, onDisk) => {
      expect(check(vue, listed, onDisk)).toBeFalsy();
    });

    it("is false when nothing says what the contents have to be", () => {
      const loose = { ...vue, integrity: undefined };

      expect(check(loose, loose, vue)).toBeFalsy();
    });
  });

  it.each([
    [{ os: [process.platform], cpu: [process.arch] }, false],
    [{ os: ["amiga"] }, true],
    [{ cpu: ["6502"] }, true],
    [{ os: [`!${process.platform}`] }, true],
    [{ os: ["!amiga"] }, false],
    [{}, false],
  ])("knows whether an optional package is for another computer: %j", (entry, isOther) => {
    expect(isForElsewhere({ ...entry, optional: true })).toBe(isOther);
    // npm refuses one that is not optional, instead of leaving it out
    expect(isForElsewhere(entry)).toBeFalsy();
  });
});
