import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LockedEntry } from "../../../context/lockfile";
import type { IExecutionContext } from "../../../context/IExecutionContext";

const { state } = vi.hoisted(() => ({ state: { packages: null as Record<string, LockedEntry> | null, installed: [] as string[], manifests: [] as object[] } }));
vi.mock("../../../context/lockfile", async (original) => ({
  ...await original<object>(),
  readLockfile: () => ({ packages: state.packages ?? {}, root: "" }),
  readManifests: () => state.manifests,
  isInstalled: (_lockfile: unknown, path: string) => state.installed.includes(path),
}));

import { LockfileAgeService } from "../LockfileAgeService";

const OLD = "2026-01-01T00:00:00.000Z";
const NEW = "2026-12-30T00:00:00.000Z";
const service = new LockfileAgeService({ cutoff: new Date("2026-12-25T00:00:00Z") } as IExecutionContext);
const from = (name: string, version: string): LockedEntry =>
  ({ version, resolved: `https://registry.npmjs.org/${name}/-/${name.split("/").at(-1)}-${version}.tgz` });

/** What the registry knows: times by package. The short metadata has only the last change. */
const registry = new Map<string, Record<string, string>>();
const ask = vi.fn(async (url: string, { headers }: { headers: Record<string, string> }) => {
  const time = registry.get(decodeURIComponent(url.replace("https://registry.npmjs.org/", "")));
  if (!time) return { ok: false, status: 503 };
  return { ok: true, json: async () => headers.accept ? { modified: Object.values(time).sort().at(-1) } : { time } };
});

beforeEach(() => {
  vi.stubGlobal("fetch", ask);
  ask.mockClear();
  registry.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("LockfileAgeService", () => {
  it("finds a version newer than the buffer, wherever in the tree it is", async () => {
    registry.set("vue", { "3.5.0": OLD, "3.5.1": NEW }).set("@scope/core", { "1.0.0": NEW });
    state.packages = {
      "": { version: "1.0.0" },
      "node_modules/vue": from("vue", "3.5.0"),
      "node_modules/other/node_modules/vue": from("vue", "3.5.1"),
      "node_modules/@scope/core": from("@scope/core", "1.0.0"),
    };

    expect(await service.check()).toStrictEqual({
      checked: 3,
      tooNew: [{ spec: "@scope/core@1.0.0", publishedAt: NEW }, { spec: "vue@3.5.1", publishedAt: NEW }],
      unknown: [],
      elsewhere: {},
      hasIndirect: false,
    });
  });

  it("asks once for a package nothing was published in lately", async () => {
    registry.set("vue", { "3.4.0": OLD, "3.5.0": OLD });
    state.packages = { "node_modules/vue": from("vue", "3.5.0"), "node_modules/a/node_modules/vue": from("vue", "3.4.0") };

    expect(await service.check()).toMatchObject({ checked: 2, tooNew: [], unknown: [] });
    expect(ask).toHaveBeenCalledOnce();
  });

  it("goes by the address, not by the labels beside it", async () => {
    registry.set("evil", { "6.6.6": NEW });
    state.packages = { "node_modules/vue": { ...from("evil", "6.6.6"), name: "vue", version: "3.5.0" } };

    expect(await service.check()).toMatchObject({ tooNew: [{ spec: "evil@6.6.6" }] });
  });

  it("says which versions the registry didn't answer for or doesn't have", async () => {
    registry.set("vue", { "3.5.0": NEW });
    state.packages = { "node_modules/vue": from("vue", "3.4.9"), "node_modules/silent": from("silent", "1.0.0") };

    expect(await service.check()).toMatchObject({ tooNew: [], unknown: ["silent@1.0.0", "vue@3.4.9"] });
  });

  it("leaves out folders of the project and what comes inside another package", async () => {
    state.packages = {
      "packages/app": { version: "1.0.0" },
      "node_modules/app": { resolved: "packages/app", link: true },
      "node_modules/a": { ...from("a", "1.0.0"), bundleDependencies: ["bundled"] },
      "node_modules/a/node_modules/bundled": { version: "1.0.0" },
      "node_modules/a/node_modules/bundled/node_modules/deep": { version: "1.0.0" },
    };
    registry.set("a", { "1.0.0": OLD });

    expect(await service.check()).toStrictEqual({ checked: 1, tooNew: [], unknown: [], elsewhere: {}, hasIndirect: false });
  });

  it("doesn't believe that something is bundled when npm downloads it", async () => {
    registry.set("vue", { "3.5.0": NEW });
    const root = { bundleDependencies: ["vue"] };
    const marked = { ...from("vue", "3.5.0"), inBundle: true };
    const each: Record<string, LockedEntry & { inBundle?: boolean }>[] = [
      { "": root, "node_modules/vue": marked },
      { "packages/app": root, "packages/app/node_modules/vue": { version: "3.5.0" } },
      { "node_modules/a": { link: true }, "node_modules/a/node_modules/vue": { version: "3.5.0", inBundle: true } },
    ];

    for (const packages of each) {
      state.packages = packages;
      expect(await service.check()).toMatchObject({ tooNew: [{ spec: "vue@3.5.0" }] });
    }
  });

  it.each([
    ["git+ssh://git@github.com/me/fork.git#abc", "github.com"],
    ["https://npm.example.com/vue/-/vue-3.5.0.tgz", "npm.example.com"],
    ["file:../vue-3.5.0.tgz", "file:../vue-3.5.0.tgz"],
    ["https://registry.npmjs.org.example.com/vue/-/vue-3.5.0.tgz", "registry.npmjs.org.example.com"],
    ["http://registry.npmjs.org/vue/-/vue-3.5.0.tgz", "registry.npmjs.org"],
    ["https://me@registry.npmjs.org/vue/-/vue-3.5.0.tgz", "registry.npmjs.org"],
    ["https://registry.npmjs.org/vue/-/vue-3.5.0.tgz?x=.tgz", "registry.npmjs.org"],
    ["https://registry.npmjs.org/vue/-/vue-3.5.0.tgz/../../../evil/-/evil-1.0.0.tgz", "registry.npmjs.org"],
    ["https://registry.npmjs.org/vue/-/evil-3.5.0.tgz", "registry.npmjs.org"],
  ])("takes %s for something else than vue from the registry", async (resolved, source) => {
    registry.set("vue", { "3.5.0": OLD });
    state.packages = { "node_modules/vue": { version: "3.5.0", resolved } };
    const { elsewhere, unknown } = (await service.check());

    // Either it isn't an address of the registry, or what is really there is asked for
    expect(elsewhere[source] ?? unknown).toStrictEqual([elsewhere[source] ? "vue" : "evil@1.0.0"]);
  });

  it("reads an encoded address of a scoped package", async () => {
    registry.set("@vue/core", { "3.5.0-rc.1": NEW });
    state.packages = { "node_modules/@vue/core": { resolved: "https://registry.npmjs.org/@vue%2fcore/-/core-3.5.0-rc.1.tgz" } };

    expect(await service.check()).toMatchObject({ tooNew: [{ spec: "@vue/core@3.5.0-rc.1" }] });
  });

  describe("when the registry has trouble", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("asks once more", async () => {
      registry.set("vue", { "3.5.0": OLD });
      state.packages = { "node_modules/vue": from("vue", "3.5.0") };
      ask.mockRejectedValueOnce(new TypeError("fetch failed"));

      const checking = service.check();
      await vi.runAllTimersAsync();

      expect(await checking).toMatchObject({ checked: 1, unknown: [] });
    });

    it("gives up after a few packages instead of waiting for hundreds", async () => {
      state.packages = Object.fromEntries(Array.from({ length: 300 }, (_item, index) => [`node_modules/p${index}`, from(`p${index}`, "1.0.0")]));
      const fresh = new LockfileAgeService({ cutoff: new Date("2026-12-25T00:00:00Z") } as IExecutionContext);

      const checking = fresh.check();
      await vi.runAllTimersAsync();

      expect((await checking).unknown).toHaveLength(300);
      expect(ask.mock.calls.length).toBeLessThan(100);
    });
  });

  it("works with a lockfile without addresses, also for an alias", async () => {
    registry.set("vue", { "3.5.0": NEW });
    state.packages = { "node_modules/vue-old": { name: "vue", version: "3.5.0" } };

    expect(await service.check()).toMatchObject({ tooNew: [{ spec: "vue@3.5.0" }] });
  });

  it("finds addresses in package.json that the lockfile doesn't have, or when there is none", async () => {
    state.packages = null;
    state.manifests = [
      { dependencies: { u: "https://example.com/u.tgz", g: "me/fork", vue: "^3.0.0", old: "npm:vue@2.7.0", own: "file:packages/own", w: "workspace:*" } },
      { optionalDependencies: { s: "git+ssh://git@github.com/me/s.git" }, peerDependencies: { a: "file:a.tgz" } },
    ];

    expect((await service.check()).elsewhere).toStrictEqual({ "example.com": ["u"], "me/fork": ["g"], "github.com": ["s"], "file:a.tgz": ["a"] });
    state.manifests = [];
  });

  it.each([
    "me/fork", "me/fork#main", "me/fork?x", "~me/fork", "m+e/fork", "me/fo~rk", "sourcehut:~me/fork", "ssh://git@github.com/me/fork.git",
    "git://example.com/fork.git", "git@github.com:me/fork.git", "GITHUB:me/fork", " https://example.com/fork", "fork.tgz", "file:fork.tar.gz", "gist:abc",
  ])("takes %j for an address", async (spec) => {
    state.packages = {};
    state.manifests = [{ dependencies: { fork: spec } }];

    expect(Object.values((await service.check()).elsewhere)).toStrictEqual([["fork"]]);
    state.manifests = [];
  });

  it.each(["^1.0.0", "1.x || >=2 <3", "latest", "*", "", "npm:vue@3.5.0", "workspace:^", "catalog:", "file:packages/own", "link:../own", "./own", "../own", "~/own"])("doesn't take %j for an address", async (spec) => {
    state.packages = {};
    state.manifests = [{ dependencies: { own: spec } }];

    expect((await service.check()).elsewhere).toStrictEqual({});
    state.manifests = [];
  });

  it("knows when only a dependency asks for something from elsewhere", async () => {
    state.packages = { "node_modules/fork": { version: "1.0.0", resolved: "git+ssh://git@github.com/me/fork.git#abc" } };
    expect((await service.check()).hasIndirect).toBeTruthy();

    state.manifests = [{ dependencies: { fork: "me/fork" } }];
    expect((await service.check()).hasIndirect).toBeFalsy();
    state.manifests = [];
  });

  it("doesn't take a date that is none for an old one", async () => {
    registry.set("vue", { "3.5.0": "soon" });
    state.packages = { "node_modules/vue": from("vue", "3.5.0") };

    expect((await service.check()).tooNew).toHaveLength(1);
  });

  it("names a package installed under another one's name, unless package.json gave it", async () => {
    registry.set("is-number", { "7.0.0": OLD });
    state.packages = { "node_modules/lodash": from("is-number", "7.0.0") };
    expect((await service.check()).elsewhere).toStrictEqual({ "another package, is-number": ["lodash"] });

    state.manifests = [{ dependencies: { lodash: "npm:is-number@7.0.0" } }];
    expect((await service.check()).elsewhere).toStrictEqual({});
    state.manifests = [];
  });

  it("believes a dependency that asks for an alias only when the registry says the same", async () => {
    registry.set("is-number", { "7.0.0": OLD }).set("a", { "1.0.0": OLD });
    state.packages = {
      "node_modules/lodash": from("is-number", "7.0.0"),
      "node_modules/a": { ...from("a", "1.0.0"), dependencies: { lodash: "npm:is-number@7.0.0" } },
    };
    const real = ask.getMockImplementation()!;
    const answerFor = (dependencies: object) => ask.mockImplementation(async (url, options) =>
      url.endsWith("/a/1.0.0") ? { ok: true, json: async () => ({ dependencies }) } as never : real(url, options));

    answerFor({ lodash: "npm:is-number@^7.0.0" });
    expect((await service.check()).elsewhere).toStrictEqual({});
    answerFor({});
    expect((await service.check()).elsewhere).toStrictEqual({ "another package, is-number": ["lodash"] });
    ask.mockImplementation(real);
  });

  it("can leave out what npm brings nothing new for", async () => {
    registry.set("vue", { "3.5.0": NEW }).set("vite", { "8.0.0": NEW }).set("vite-amiga", { "8.0.0": NEW });
    state.packages = {
      "node_modules/vue": from("vue", "3.5.0"),
      "node_modules/vite": from("vite", "8.0.0"),
      "node_modules/vite-amiga": { ...from("vite-amiga", "8.0.0"), optional: true, os: ["amiga"] },
    };
    state.installed = ["node_modules/vue"];

    expect((await service.check(true)).tooNew).toStrictEqual([{ spec: "vite@8.0.0", publishedAt: NEW }]);
    expect((await service.check()).tooNew).toHaveLength(3);
  });

  it.each(["https://evil.example.com/vue.tgz", "latest", "", "^3.5.0"])("doesn't take %j for a version when there is no address", async (version) => {
    registry.set("vue", { "3.5.0": OLD });
    state.packages = { "node_modules/vue": { version } };

    expect(await service.check()).toMatchObject({ checked: 0, unknown: [] });
    expect(Object.values((await service.check()).elsewhere)).toStrictEqual([["vue"]]);
  });
});
