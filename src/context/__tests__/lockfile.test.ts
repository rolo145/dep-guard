import fs from "fs";
import os from "os";
import { join, relative } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findLeftOut, getLockedVersion, isInstalled, type Lockfile, readLockfile, readManifests } from "../lockfile";

const { npm } = vi.hoisted(() => ({ npm: { root: "" as string | null, hasSetting: false } }));
vi.mock("../../utils/npm", () => ({ askNpm: () => npm.root, hasNpmSetting: () => npm.hasSetting }));

const give = (files: Record<string, string>): void => {
  const at = (path: unknown): string | undefined => files[relative(npm.root!, String(path)).replaceAll("\\", "/")];
  vi.spyOn(fs, "existsSync").mockImplementation((path) => at(path) !== undefined);
  vi.spyOn(fs, "readFileSync").mockImplementation((path) => at(path)!);
};
const lock = (version: string): string => JSON.stringify({ packages: { "node_modules/vue": { version } } });
const vue = (): string | undefined => getLockedVersion(readLockfile()!, "vue");

describe("readLockfile()", () => {
  beforeEach(() => {
    npm.root = process.cwd();
    npm.hasSetting = false;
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
    const here = relative(npm.root!, process.cwd()).replaceAll("\\", "/");
    const packages = { "node_modules/vue": { version: "1.0.0" }, [`${here}/node_modules/vue`]: { version: "3.0.0" }, "node_modules/vite": { version: "8.0.0" } };
    give({ "package-lock.json": JSON.stringify({ packages }) });

    expect(vue()).toBe("3.0.0");
    expect(getLockedVersion(readLockfile()!, "vite")).toBe("8.0.0");
  });

  it("goes by what is installed when there is no lockfile, as npm does", () => {
    give({ "node_modules": "", "node_modules/.package-lock.json": lock("3.0.0") });

    expect(vue()).toBe("3.0.0");
  });

  it("has no packages only when there is nothing installed either", () => {
    give({});
    expect(readLockfile()).toMatchObject({ packages: {}, installed: {} });

    give({ "yarn.lock": "" });
    expect(() => readLockfile()).toThrow("yarn.lock");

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
      const fork = { version: "1.0.0", resolved: `git+ssh://git@github.com/me/vue.git#${"a1".repeat(20)}` };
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
      const branch = { version: "1.0.0", resolved: "git+ssh://git@github.com/me/vue.git#main" };
      expect(check(branch, branch, vue)).toBeFalsy();
    });

    it("believes a package inside another one as much as the other one", () => {
      const inner = "node_modules/vue/node_modules/inner";
      const disk = { "node_modules/vue/package.json": JSON.stringify(vue), [`${inner}/package.json`]: "{\"version\":\"2.0.0\"}" };
      const list = (outer: object): string => JSON.stringify({ packages: { "node_modules/vue": outer, [inner]: { version: "2.0.0" } } });

      give({ "package-lock.json": list(vue), "node_modules/.package-lock.json": list(vue), ...disk });
      expect(isInstalled(readLockfile()!, inner)).toBeTruthy();
      give({ "package-lock.json": list(vue), "node_modules/.package-lock.json": list({ ...vue, integrity: "sha512-b" }), ...disk });
      expect(isInstalled(readLockfile()!, inner)).toBeFalsy();
    });
  });

  it.each([null, "npm warn Unknown project config", "/somewhere/else"])("doesn't take a wrong answer of npm for a project without a lockfile: %j", (answer) => {
    give({});
    npm.root = answer;

    expect(() => readLockfile()).toThrow("npm didn't say which folder");
  });

  describe("findLeftOut()", () => {
    const find = (packages: Lockfile["packages"]): string[] => [...findLeftOut({ packages, installed: {}, root: "", here: "" })];

    it.each([
      [{ os: [process.platform], cpu: [process.arch] }, false],
      [{ os: ["amiga"] }, true],
      [{ cpu: ["6502"] }, true],
      [{ os: [`!${process.platform}`] }, true],
      [{ os: ["!amiga"] }, false],
      [{}, false],
    ])("knows whether an optional package is for another computer: %j", (entry, isOther) => {
      expect(find({ "node_modules/p": { ...entry, optional: true } })).toHaveLength(isOther ? 1 : 0);
      // npm refuses one that is not optional, instead of leaving it out
      expect(find({ "node_modules/p": entry })).toHaveLength(0);
    });

    it("leaves out what is inside such a package, but nothing another package could use", () => {
      const packages = {
        "node_modules/amiga": { optional: true, os: ["amiga"] },
        "node_modules/amiga/node_modules/inner": { optional: true },
        "node_modules/amiga-tools": { optional: true },
        "node_modules/shared": { optional: true },
      };

      expect(find(packages)).toStrictEqual(["node_modules/amiga", "node_modules/amiga/node_modules/inner"]);
    });

    it("leaves out nothing when npm is set to install for another system or by force", () => {
      npm.hasSetting = true;

      expect(find({ "node_modules/p": { optional: true, os: ["amiga"] } })).toStrictEqual([]);
    });
  });

  it.each(["node_modules", "node_modules/@scope", "packages/app", ""])("doesn't let an entry named %j hide everything in it", (path) => {
    const packages = { [path]: { optional: true, os: ["amiga"] }, "node_modules/@scope/p": { optional: true }, "node_modules/vue": {} };

    expect(findLeftOut({ packages, installed: {}, root: "", here: "" }).size).toBe(0);
  });

  it("doesn't leave out what is inside a package for another system without being optional", () => {
    const packages = { "node_modules/p": { optional: true, os: ["amiga"] }, "node_modules/p/node_modules/vue": {} };

    expect([...findLeftOut({ packages, installed: {}, root: "", here: "" })]).toStrictEqual(["node_modules/p"]);
  });

  it("reads the package.json of every workspace", () => {
    const root = fs.mkdtempSync(join(os.tmpdir(), "dep-guard-"));
    const write = (folder: string, data: object): void => {
      fs.mkdirSync(join(root, folder), { recursive: true });
      fs.writeFileSync(join(root, folder, "package.json"), JSON.stringify(data));
    };
    write("", { name: "all", workspaces: ["packages/*"] });
    write("packages/a", { name: "a" });
    write("packages/b", { name: "b" });

    expect(readManifests(root).map(({ name }) => name).sort()).toStrictEqual(["a", "all", "b"]);
    fs.rmSync(root, { recursive: true });
  });
});
