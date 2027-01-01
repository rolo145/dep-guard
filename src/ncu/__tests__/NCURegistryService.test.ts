import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockSpinner = {
  start: vi.fn().mockReturnThis(),
  stop: vi.fn().mockReturnThis(),
  stopAndPersist: vi.fn().mockReturnThis(),
  text: "",
};

vi.mock("../../logger", () => ({
  logger: {
    spinner: vi.fn(() => mockSpinner),
    progress: vi.fn(),
    warning: vi.fn(),
    newLine: vi.fn(),
  },
}));

const { locked } = vi.hoisted(() => ({ locked: { packages: {} as Record<string, { version: string }> } }));
vi.mock("../../context/lockfile", async (original) => ({ ...await original<object>(), readLockfile: () => ({ packages: locked.packages, installed: {}, root: "", here: "" }) }));

import { NCURegistryService } from "../NCURegistryService";
import type { IExecutionContext } from "../../context/IExecutionContext";

describe("NCURegistryService", () => {
  let service: NCURegistryService;
  let mockContext: IExecutionContext;
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    locked.packages = {};

    // Mock context
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 7);

    mockContext = {
      cutoff: cutoffDate,
      cutoffIso: cutoffDate.toISOString(),
      days: 7,
      allDependencies: {
        lodash: "^4.17.0",
        express: "^4.18.0",
      },
      dependencies: {},
      devDependencies: {},
      scripts: {},
      scriptNames: { lint: "lint", typecheck: "typecheck", test: "test", build: "build" },
      raw: {},
      hasScript: vi.fn(),
      hasPackage: vi.fn(),
      getPackageVersion: vi.fn(),
    };

    service = new NCURegistryService(mockContext);

    // Mock global fetch
    mockFetch = vi.fn();
    global.fetch = mockFetch as unknown as typeof fetch;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("filterUpdatesByAge()", () => {
    it("returns empty object for empty updates", async () => {
      const result = await service.filterUpdatesByAge({});

      expect(result).toStrictEqual({});
    });

    it("includes package when safe version is available", async () => {
      const oldDate = new Date();
      oldDate.setDate(oldDate.getDate() - 14);

      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            versions: { "5.0.0": {} },
            time: { "5.0.0": oldDate.toISOString() },
          }),
      });

      const result = await service.filterUpdatesByAge({ lodash: "5.0.0" });

      expect(result).toStrictEqual({ lodash: "5.0.0" });
    });

    it("excludes package when no safe version found", async () => {
      const recentDate = new Date();
      recentDate.setDate(recentDate.getDate() - 1);

      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            versions: { "5.0.0": {} },
            time: { "5.0.0": recentDate.toISOString() },
          }),
      });

      const result = await service.filterUpdatesByAge({ lodash: "5.0.0" });

      expect(result).toStrictEqual({});
    });

    it("excludes prerelease versions", async () => {
      const oldDate = new Date();
      oldDate.setDate(oldDate.getDate() - 14);

      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            versions: { "5.0.0-beta.1": {}, "4.18.0": {} },
            time: {
              "5.0.0-beta.1": oldDate.toISOString(),
              "4.18.0": oldDate.toISOString(),
            },
          }),
      });

      const result = await service.filterUpdatesByAge({ lodash: "5.0.0-beta.1" });

      expect(result).toStrictEqual({ lodash: "4.18.0" });
    });

    describe("when the age can't be found out", () => {
      beforeEach(() => {
        vi.useFakeTimers();
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it.each([
        ["an error of the registry", () => mockFetch.mockResolvedValue({ ok: false, status: 500 })],
        ["a dropped connection", () => mockFetch.mockRejectedValue(new TypeError("fetch failed"))],
        ["a timeout", () => mockFetch.mockRejectedValue(new DOMException("aborted", "AbortError"))],
        ["an answer without versions", () => mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) })],
      ])("leaves the package out after %s and says so", async (_what, prepare) => {
        prepare();

        const filtering = service.filterUpdatesByAge({ lodash: "5.0.0" });
        await vi.runAllTimersAsync();

        expect(await filtering).toStrictEqual({});
        expect(service.notChecked).toStrictEqual(["lodash"]);
        expect(mockSpinner.stopAndPersist).toHaveBeenCalledWith({ symbol: "⚠", text: expect.stringContaining("lodash (left out") });
      });
    });

    it("still offers a package of a private registry, with a warning", async () => {
      mockFetch.mockResolvedValue({ ok: false, status: 404 });

      // Exact, or it couldn't be installed
      expect(await service.filterUpdatesByAge({ lodash: "^5.0.0", express: "5.x" })).toStrictEqual({ lodash: "5.0.0" });
      expect(service.notChecked).toStrictEqual(["express"]);
      expect(mockSpinner.stopAndPersist).toHaveBeenCalledWith({ symbol: "⚠", text: expect.stringContaining("age was not checked") });
    });

    describe("when the project is ahead of the buffer", () => {
      const DAY = 24 * 60 * 60 * 1000;
      const old = new Date(Date.now() - 30 * DAY).toISOString();
      const fresh = new Date(Date.now() - DAY).toISOString();

      it.each([
        ["package.json", "7.1.2", undefined],
        ["the lockfile", "^7.0.0", "7.1.2"],
        ["a prerelease", "8.0.0-rc.1", undefined],
      ])("doesn't offer the older version, by %s", async (_where, spec, installed) => {
        mockContext.allDependencies.lodash = spec;
        locked.packages = installed ? { "node_modules/lodash": { version: installed } } : {};
        mockFetch.mockResolvedValue({ ok: true, json: async () => ({ versions: { "7.0.6": {}, "7.1.3": {} }, time: { "7.0.6": old, "7.1.3": fresh } }) });

        expect(await service.filterUpdatesByAge({ lodash: "7.1.3" })).toStrictEqual({});
        expect(mockSpinner.stopAndPersist).toHaveBeenCalledWith({ symbol: "⊘", text: expect.stringContaining("you have a newer one") });
      });

      it("still pins what is installed already", async () => {
        mockContext.allDependencies.lodash = "^7.0.0";
        locked.packages = { "node_modules/lodash": { version: "7.0.6" } };
        mockFetch.mockResolvedValue({ ok: true, json: async () => ({ versions: { "7.0.6": {} }, time: { "7.0.6": old } }) });

        expect(await service.filterUpdatesByAge({ lodash: "^7.0.6" })).toStrictEqual({ lodash: "7.0.6" });
      });
    });

    it("skips package when safe version matches current", async () => {
      const oldDate = new Date();
      oldDate.setDate(oldDate.getDate() - 14);

      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            versions: { "4.17.0": {} },
            time: { "4.17.0": oldDate.toISOString() },
          }),
      });

      const result = await service.filterUpdatesByAge({ lodash: "5.0.0" });

      expect(result).toStrictEqual({});
    });

    it("handles scoped packages", async () => {
      const oldDate = new Date();
      oldDate.setDate(oldDate.getDate() - 14);

      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            versions: { "3.0.0": {} },
            time: { "3.0.0": oldDate.toISOString() },
          }),
      });

      mockContext.allDependencies["@vue/reactivity"] = "^2.0.0";

      const result = await service.filterUpdatesByAge({ "@vue/reactivity": "3.0.0" });

      expect(result).toStrictEqual({ "@vue/reactivity": "3.0.0" });
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining("@vue%2Freactivity"),
        expect.any(Object)
      );
    });

    it("returns older safe version when latest is too new", async () => {
      const oldDate = new Date();
      oldDate.setDate(oldDate.getDate() - 14);
      const recentDate = new Date();
      recentDate.setDate(recentDate.getDate() - 1);

      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            versions: { "5.0.0": {}, "4.19.0": {} },
            time: {
              "5.0.0": recentDate.toISOString(),
              "4.19.0": oldDate.toISOString(),
            },
          }),
      });

      const result = await service.filterUpdatesByAge({ lodash: "5.0.0" });

      expect(result).toStrictEqual({ lodash: "4.19.0" });
    });

    it("processes multiple packages", async () => {
      const oldDate = new Date();
      oldDate.setDate(oldDate.getDate() - 14);

      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            versions: { "5.0.0": {} },
            time: { "5.0.0": oldDate.toISOString() },
          }),
      });

      const result = await service.filterUpdatesByAge({
        lodash: "5.0.0",
        express: "5.0.0",
      });

      expect(Object.keys(result)).toHaveLength(2);
    });

    it("stops spinner after processing", async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            versions: {},
            time: {},
          }),
      });

      await service.filterUpdatesByAge({ lodash: "5.0.0" });

      expect(mockSpinner.stop).toHaveBeenCalled();
    });
  });
});
