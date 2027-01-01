import fs from "fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IExecutionContext } from "../../../context/IExecutionContext";

const { state } = vi.hoisted(() => ({
  state: { output: "", lockfile: {} as object, manifests: [] as object[], isInstalled: false, error: "", asked: [] as string[] },
}));
vi.mock("../blocking", () => ({ ERROR_ON_BLOCK: "--error-on-block", requireWorkingScfw: vi.fn() }));
vi.mock("../../../utils/command", () => ({ runWithOutput: (_program: string, args: string[]) => {
    state.asked = args;
    return { success: true, output: state.output };
  } }));
vi.mock("../../../context/lockfile", async (original) => ({
  ...await original<object>(),
  readLockfile: () => {
    if (state.error) throw new Error(state.error);
    return state.lockfile;
  },
  readManifests: () => state.manifests,
  isInstalled: () => state.isInstalled,
  findLeftOut: () => new Set(),
}));

const count = vi.hoisted(() => vi.fn());
vi.mock("../../../npq/osv", () => ({ countVulnerabilities: count }));

const { ScfwCoverageService } = await import("../ScfwCoverageService");
const service = new ScfwCoverageService({ cutoffIso: "2024-01-01T00:00:00.000Z" } as IExecutionContext);
const list = (...targets: string[]): string => `[SCFW] INFO: Command would install: [${targets.join(", ")}]`;

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(fs, "existsSync").mockReturnValue(false);
  Object.assign(state, { output: list(), lockfile: { packages: {}, installed: {}, root: "/p", here: "" }, manifests: [{}], isInstalled: false, error: "" });
});

it("finds none when scfw sees every package", async () => {
  state.output = list("ms@2.1.3", "@vue/shared@3.5.0");

  expect(await service.findGap(["ms@2.1.3", "@vue/shared@3.5.0"])).toBeNull();
  expect(await service.findGap()).toBeNull();
});

it("finds one when scfw doesn't see a package that isn't installed", async () => {
  state.output = list("ms@2.1.3");
  expect(await service.findGap(["ms@2.1.3", "lodash@4.17.15"])).toContain("lodash@4.17.15");

  Object.assign(state, { isInstalled: true, lockfile: { ...state.lockfile, packages: { "node_modules/lodash": { version: "4.17.15" } } } });
  expect(await service.findGap(["ms@2.1.3", "lodash@4.17.15"])).toBeNull();
});

it.each([
  ["npm failed for it", () => { state.output = `[SCFW] INFO: Input npm install command results in error: nothing will be installed\n${list()}`; }],
  ["it says nothing", () => { state.output = ""; }],
  ["there are workspaces", () => { state.manifests = [{ workspaces: ["packages/*"] }]; }],
  ["it runs in a workspace", () => { state.lockfile = { ...state.lockfile, here: "packages/a" }; }],
  ["there is a shrinkwrap", () => { vi.spyOn(fs, "existsSync").mockReturnValue(true); }],
  ["the lockfile can't be read", () => { state.error = "could not read package-lock.json"; }],
  ["it sees nothing and packages are missing", () => { state.lockfile = { ...state.lockfile, packages: { "node_modules/ms": {} } }; }],
  ["it sees nothing and nothing was ever installed", () => { state.manifests = [{ dependencies: { ms: "2.1.3" } }]; }],
])("finds one when %s", async (_when, prepare) => {
  prepare();

  expect(await service.findGap()).toEqual(expect.any(String));
});

it("finds none when everything is installed already", async () => {
  state.lockfile = { ...state.lockfile, packages: { "node_modules/ms": {} }, installed: { "node_modules/ms": {} } };

  expect(await service.findGap()).toBeNull();
});

describe("with a package under another name", () => {
  const alias = { version: "4.17.15", resolved: "https://registry.npmjs.org/lodash/-/lodash-4.17.15.tgz" };

  it.each([[0, null], [5, "known vulnerabilities"], [null, "could not be looked up"]])("looks up the real one: %j", async (found, gap) => {
    count.mockResolvedValue(found);
    Object.assign(state, { output: list("my-utils@4.17.15"), manifests: [{ dependencies: { "my-utils": "NPM:lodash@^4.17.0" } }], lockfile: { ...state.lockfile, packages: { "node_modules/my-utils": alias } } });

    const result = await service.findGap();

    expect(count).toHaveBeenCalledWith("lodash", "4.17.15");
    if (gap) expect(result).toContain(gap);
    else expect(result).toBeNull();
  });

  it.each([
    ["isn't in the lockfile", "npm:lodash@^4.17.0", {}],
    ["is there only deeper in the tree", "npm:lodash@4.17.15", { "node_modules/a/node_modules/my-utils": alias }],
    ["is another package there", "npm:minimist@4.17.15", { "node_modules/my-utils": alias }],
    ["has another version there", "npm:lodash@4.17.20", { "node_modules/my-utils": alias }],
    ["has a range that can't be told", "npm:lodash@>=4 <5", { "node_modules/my-utils": alias }],
    ["has no version", "npm:lodash", { "node_modules/my-utils": alias }],
  ])("finds a gap when it %s", async (_what, spec, packages) => {
    count.mockResolvedValue(0);
    Object.assign(state, { output: list("my-utils@4.17.15"), manifests: [{ dependencies: { "my-utils": spec } }], lockfile: { ...state.lockfile, packages } });

    expect(await service.findGap()).toContain("my-utils");
  });

  it.each([{ ms: "npm:lodash@4.17.15" }, { a: { b: { ".": "1.0.0", ms: " NPM:lodash@4.17.15" } } }, { ms: "$own" }, { ms: "$missing" }])("finds a gap in overrides: %j", async (overrides) => {
    Object.assign(state, { output: list("ms@4.17.15"), manifests: [{ overrides, dependencies: { own: "npm:lodash@4.17.15" } }] });

    expect(await service.findGap()).toContain("overrides");
  });

  it("finds none in overrides that only change versions", async () => {
    Object.assign(state, { output: list("ms@2.1.3"), manifests: [{ overrides: { ms: "2.1.3", a: { b: "$b" } }, dependencies: { b: "1.0.0" } }] });

    expect(await service.findGap()).toBeNull();
  });
});

it("looks for what npm would install with the date the user accepted", async () => {
  state.output = list("ms@2.1.3");
  await service.findGap(["ms@2.1.3"], "2027-01-01T00:00:00.000Z");

  expect(state.asked).toContain("2027-01-01T00:00:00.000Z");
});
