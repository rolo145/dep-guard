import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LockedEntry } from "../../../context/lockfile";
import type { IExecutionContext } from "../../../context/IExecutionContext";

const { state } = vi.hoisted(() => ({ state: { packages: null as Record<string, LockedEntry> | null } }));
vi.mock("../../../context/lockfile", () => ({ readLockedPackages: () => state.packages }));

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
      elsewhere: [],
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

  it("names what comes from elsewhere, and leaves out folders and bundled packages", async () => {
    state.packages = {
      "packages/app": { version: "1.0.0" },
      "node_modules/app": { resolved: "packages/app", link: true },
      "node_modules/a/node_modules/bundled": { version: "1.0.0", inBundle: true },
      "node_modules/fork": { version: "1.0.0", resolved: "git+ssh://git@github.com/me/fork.git#abc" },
      "node_modules/mine": { version: "1.0.0", resolved: "https://npm.example.com/mine/-/mine-1.0.0.tgz" },
    };

    expect(await service.check()).toStrictEqual({ checked: 0, tooNew: [], unknown: [], elsewhere: ["fork", "mine"] });
    expect(ask).not.toHaveBeenCalled();
  });

  it("works with a lockfile without addresses, also for an alias", async () => {
    registry.set("vue", { "3.5.0": NEW });
    state.packages = { "node_modules/vue-old": { name: "vue", version: "3.5.0" } };

    expect(await service.check()).toMatchObject({ tooNew: [{ spec: "vue@3.5.0" }] });
  });

  it("has nothing to say without a lockfile", async () => {
    state.packages = null;

    expect(await service.check()).toBeNull();
  });
});
