import fs from "fs";
import { beforeEach, expect, it, vi } from "vitest";
import type { IExecutionContext } from "../../../context/IExecutionContext";

const { state } = vi.hoisted(() => ({
  state: { output: "", lockfile: {} as object, manifests: [] as object[], isInstalled: false, error: "" },
}));
vi.mock("../blocking", () => ({ ERROR_ON_BLOCK: "--error-on-block", requireWorkingScfw: vi.fn() }));
vi.mock("../../../utils/command", () => ({ runWithOutput: () => ({ success: true, output: state.output }) }));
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

const { ScfwCoverageService } = await import("../ScfwCoverageService");
const service = new ScfwCoverageService({ cutoffIso: "2024-01-01T00:00:00.000Z" } as IExecutionContext);
const list = (...targets: string[]): string => `[SCFW] INFO: Command would install: [${targets.join(", ")}]`;

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(fs, "existsSync").mockReturnValue(false);
  Object.assign(state, { output: list(), lockfile: { packages: {}, installed: {}, root: "/p", here: "" }, manifests: [{}], isInstalled: false, error: "" });
});

it("finds none when scfw sees every package", () => {
  state.output = list("ms@2.1.3", "@vue/shared@3.5.0");

  expect(service.findGap(["ms@2.1.3", "@vue/shared@3.5.0"])).toBeNull();
  expect(service.findGap()).toBeNull();
});

it("finds one when scfw doesn't see a package that isn't installed", () => {
  state.output = list("ms@2.1.3");
  expect(service.findGap(["ms@2.1.3", "lodash@4.17.15"])).toContain("lodash@4.17.15");

  Object.assign(state, { isInstalled: true, lockfile: { ...state.lockfile, packages: { "node_modules/lodash": { version: "4.17.15" } } } });
  expect(service.findGap(["ms@2.1.3", "lodash@4.17.15"])).toBeNull();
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
])("finds one when %s", (_when, prepare) => {
  prepare();

  expect(service.findGap()).toEqual(expect.any(String));
});

it("finds none when everything is installed already", () => {
  state.lockfile = { ...state.lockfile, packages: { "node_modules/ms": {} }, installed: { "node_modules/ms": {} } };

  expect(service.findGap()).toBeNull();
});
