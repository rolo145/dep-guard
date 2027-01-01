import { describe, it, expect, vi, beforeEach } from "vitest";

const mockSpinner = {
  start: vi.fn().mockReturnThis(),
  stop: vi.fn().mockReturnThis(),
};

const mockRunnerInstance = {
  loadUpdates: vi.fn(),
};

const mockConfirmationInstance = {
  showQueryingUpdates: vi.fn(() => mockSpinner),
  showNoUpdates: vi.fn(),
  showLeftOut: vi.fn(),
  showPotentialUpdates: vi.fn(),
  showNoSafeUpdates: vi.fn(),
  showNotChecked: vi.fn(),
  showUnanswered: vi.fn(),
  showSafeUpdates: vi.fn(),
  showGroupSummary: vi.fn(),
  promptSelection: vi.fn(),
};

const mockRegistryInstance = {
  filterUpdatesByAge: vi.fn(),
  notChecked: [] as string[],
};

const { npm } = vi.hoisted(() => ({ npm: { hasSetting: vi.fn(() => false), ask: vi.fn() } }));
vi.mock("../../utils/npm", () => ({ hasNpmSetting: npm.hasSetting, askNpm: npm.ask }));

vi.mock("../NCURunner", () => ({
  NCURunner: class {
    loadUpdates = mockRunnerInstance.loadUpdates;
  },
}));

vi.mock("../NCUConfirmation", () => ({
  NCUConfirmation: class {
    showQueryingUpdates = mockConfirmationInstance.showQueryingUpdates;
    showNoUpdates = mockConfirmationInstance.showNoUpdates;
    showLeftOut = mockConfirmationInstance.showLeftOut;
    showPotentialUpdates = mockConfirmationInstance.showPotentialUpdates;
    showNoSafeUpdates = mockConfirmationInstance.showNoSafeUpdates;
    showNotChecked = mockConfirmationInstance.showNotChecked;
    showUnanswered = mockConfirmationInstance.showUnanswered;
    showSafeUpdates = mockConfirmationInstance.showSafeUpdates;
    showGroupSummary = mockConfirmationInstance.showGroupSummary;
    promptSelection = mockConfirmationInstance.promptSelection;
  },
}));

vi.mock("../NCURegistryService", () => ({
  NCURegistryService: class {
    filterUpdatesByAge = mockRegistryInstance.filterUpdatesByAge;
    notChecked = mockRegistryInstance.notChecked;
  },
}));

import { NCUService } from "../NCUService";
import type { IExecutionContext } from "../../context/IExecutionContext";

describe("NCUService", () => {
  let service: NCUService;
  let mockContext: IExecutionContext;

  beforeEach(() => {
    vi.clearAllMocks();

    mockContext = {
      cutoff: new Date(),
      cutoffIso: new Date().toISOString(),
      days: 7,
      allDependencies: { lodash: "^4.17.0" },
      dependencies: {},
      devDependencies: {},
      scripts: {},
      scriptNames: { lint: "lint", typecheck: "typecheck", test: "test", build: "build" },
      raw: {},
      hasScript: vi.fn(),
      hasPackage: vi.fn(),
      getPackageVersion: vi.fn(),
    };

    service = new NCUService(mockContext);
  });

  describe("loadUpdates()", () => {
    it("shows spinner while loading", async () => {
      mockRunnerInstance.loadUpdates.mockResolvedValue({ updates: {}, answered: new Set(Object.keys(mockContext.allDependencies)) });

      await service.loadUpdates();

      expect(mockConfirmationInstance.showQueryingUpdates).toHaveBeenCalled();
    });

    it("stops spinner after loading", async () => {
      mockRunnerInstance.loadUpdates.mockResolvedValue({ updates: {}, answered: new Set(Object.keys(mockContext.allDependencies)) });

      await service.loadUpdates();

      expect(mockSpinner.stop).toHaveBeenCalled();
    });

    it("returns updates from runner", async () => {
      const updates = { lodash: "5.0.0" };
      mockRunnerInstance.loadUpdates.mockResolvedValue({ updates: updates, answered: new Set(Object.keys(mockContext.allDependencies)) });

      const result = await service.loadUpdates();

      expect(result).toStrictEqual(updates);
    });
  });

  describe("loadUpdates() with dependencies from elsewhere", () => {
    it.each([
      ["an npm alias", "npm:my-lib@1.0.0"],
      ["a GitHub tag", "github:me/foo#v1.0.0"],
      ["a short GitHub name", "me/foo#v1.0.0"],
      ["a git address", "git+ssh://git@example.com/me/foo.git#v1.0.0"],
      ["a folder", "file:../foo"],
    ])("leaves out %s and says so, because the registry's foo is someone else's", async (_what, spec) => {
      mockContext.allDependencies.foo = spec;
      mockRunnerInstance.loadUpdates.mockResolvedValue({ updates: { foo: "2.0.0", lodash: "5.0.0" }, answered: new Set(Object.keys(mockContext.allDependencies)) });

      expect(await service.loadUpdates()).toStrictEqual({ lodash: "5.0.0" });
      expect(mockConfirmationInstance.showLeftOut).toHaveBeenCalledWith("foo", spec);
    });

    it("leaves out what is not a dependency, such as packageManager, and says so", async () => {
      mockRunnerInstance.loadUpdates.mockResolvedValue({ updates: { npm: "12.0.0", lodash: "5.0.0" }, answered: new Set(Object.keys(mockContext.allDependencies)) });

      expect(await service.loadUpdates()).toStrictEqual({ lodash: "5.0.0" });
      expect(mockConfirmationInstance.showLeftOut).toHaveBeenCalledWith("npm", undefined);
    });
  });

  describe("showNoUpdates()", () => {
    it("delegates to confirmation", () => {
      service.showNoUpdates();

      expect(mockConfirmationInstance.showNoUpdates).toHaveBeenCalled();
    });
  });

  describe("showPotentialUpdates()", () => {
    it("delegates to confirmation with count", () => {
      service.showPotentialUpdates(10);

      expect(mockConfirmationInstance.showPotentialUpdates).toHaveBeenCalledWith(10);
    });
  });

  describe("filterByAge()", () => {
    it("delegates to registry service", async () => {
      const updates = { lodash: "5.0.0" };
      const filtered = { lodash: "4.19.0" };
      mockRegistryInstance.filterUpdatesByAge.mockResolvedValue(filtered);

      const result = await service.filterByAge(updates);

      expect(mockRegistryInstance.filterUpdatesByAge).toHaveBeenCalledWith(updates);
      expect(result).toStrictEqual(filtered);
    });
  });

  describe("showNoSafeUpdates()", () => {
    it("delegates to confirmation with days", () => {
      service.showNoSafeUpdates(7);

      expect(mockConfirmationInstance.showNoSafeUpdates).toHaveBeenCalledWith(7);
    });

    it("blames the registry when it didn't answer, not the age", () => {
      mockRegistryInstance.notChecked.push("lodash");

      service.showNoSafeUpdates(7);

      expect(mockConfirmationInstance.showNotChecked).toHaveBeenCalledWith(["lodash"]);
      expect(mockConfirmationInstance.showNoSafeUpdates).not.toHaveBeenCalled();
      mockRegistryInstance.notChecked.pop();
    });
  });

  describe("showSafeUpdates()", () => {
    it("delegates to confirmation with count", () => {
      service.showSafeUpdates(5);

      expect(mockConfirmationInstance.showSafeUpdates).toHaveBeenCalledWith(5);
    });
  });

  describe("buildChoices()", () => {
    it("returns grouped updates and choices", () => {
      const updates = { lodash: "5.0.0" };
      const deps = { lodash: "^4.17.0" };

      const result = service.buildChoices(updates, deps);

      expect(result).toHaveProperty("grouped");
      expect(result).toHaveProperty("choices");
      expect(result.grouped).toHaveProperty("major");
      expect(result.grouped).toHaveProperty("minor");
      expect(result.grouped).toHaveProperty("patch");
    });

    it("groups major updates correctly", () => {
      const updates = { lodash: "5.0.0" };
      const deps = { lodash: "^4.17.0" };

      const result = service.buildChoices(updates, deps);

      expect(result.grouped.major).toHaveLength(1);
      expect(result.grouped.major[0].name).toBe("lodash");
    });
  });

  describe("showGroupSummary()", () => {
    it("delegates to confirmation", () => {
      const grouped = { major: [], minor: [], patch: [] };

      service.showGroupSummary(grouped);

      expect(mockConfirmationInstance.showGroupSummary).toHaveBeenCalledWith(grouped);
    });
  });

  describe("promptSelection()", () => {
    it("delegates to confirmation and returns selection", async () => {
      const choices = [{ name: "test", value: { name: "lodash", version: "5.0.0" }, checked: false }];
      const selected = [{ name: "lodash", version: "5.0.0" }];
      mockConfirmationInstance.promptSelection.mockResolvedValue(selected);

      const result = await service.promptSelection(choices);

      expect(mockConfirmationInstance.promptSelection).toHaveBeenCalledWith(choices);
      expect(result).toStrictEqual(selected);
    });
  });

  describe("when the registry gives no answer", () => {
    beforeEach(() => {
      Object.assign(mockContext, { allDependencies: { lodash: "^4.17.0", vue: "^3.0.0", fork: "github:me/fork" } });
    });

    it("names the packages it gave none for, beside the updates it knows", async () => {
      mockRunnerInstance.loadUpdates.mockResolvedValue({ updates: { lodash: "^5.0.0" }, answered: new Set(["lodash"]) });

      expect(await service.loadUpdates()).toStrictEqual({ lodash: "^5.0.0" });
      expect(mockConfirmationInstance.showUnanswered).toHaveBeenCalledWith(["vue"]);
      expect(service.notChecked).toStrictEqual(["vue"]);
    });

    it("doesn't say that everything is up to date", async () => {
      mockRunnerInstance.loadUpdates.mockResolvedValue({ updates: {}, answered: new Set(["lodash"]) });

      await service.loadUpdates();
      service.showNoUpdates();

      expect(mockConfirmationInstance.showNoUpdates).toHaveBeenCalledWith(true);
    });

    it("stops when it gave none at all", async () => {
      mockRunnerInstance.loadUpdates.mockResolvedValue({ updates: {}, answered: new Set() });

      await expect(service.loadUpdates()).rejects.toThrow("The npm registry didn't answer");
    });

    it("expects none for tags and wildcards, which npm-check-updates leaves out", async () => {
      Object.assign(mockContext, { allDependencies: { vue: "latest", vite: "*", nuxt: "next", typescript: "ts5.0", react: "x" } });
      mockRunnerInstance.loadUpdates.mockResolvedValue({ updates: {}, answered: new Set() });

      expect(await service.loadUpdates()).toStrictEqual({});
      expect(service.notChecked).toStrictEqual([]);
    });

    it("doesn't blame the registry for what npm's min-release-age holds back", async () => {
      npm.hasSetting.mockReturnValueOnce(true);
      npm.ask.mockImplementation((args: string[]) => args.includes("vue") ? "3.5.0" : null);
      mockRunnerInstance.loadUpdates.mockResolvedValue({ updates: {}, answered: new Set() });

      await service.loadUpdates();

      expect(service.notChecked).toStrictEqual(["lodash"]);
    });

    it("is quiet when everything was answered, or there was nothing to ask for", async () => {
      mockRunnerInstance.loadUpdates.mockResolvedValue({ updates: {}, answered: new Set(["lodash", "vue"]) });
      await service.loadUpdates();
      service.showNoUpdates();
      Object.assign(mockContext, { allDependencies: { fork: "github:me/fork" } });
      mockRunnerInstance.loadUpdates.mockResolvedValue({ updates: {}, answered: new Set() });
      await service.loadUpdates();

      expect(mockConfirmationInstance.showUnanswered).not.toHaveBeenCalled();
      expect(mockConfirmationInstance.showNoUpdates).toHaveBeenCalledWith(false);
    });
  });

  it("lets npm-check-updates ask only about dependencies from the registry, not about anything else in package.json", async () => {
    Object.assign(mockContext, { raw: { dependencies: { lodash: "^4.17.0", fork: "me/fork" }, devDependencies: { both: "1.0.0" }, optionalDependencies: { both: "me/both" } } });
    mockRunnerInstance.loadUpdates.mockResolvedValue({ updates: {}, answered: new Set(["lodash"]) });

    await service.loadUpdates();

    const isOwn = mockRunnerInstance.loadUpdates.mock.lastCall![0] as (name: string) => boolean;
    expect(["lodash", "fork", "both", "x"].filter(isOwn)).toStrictEqual(["lodash"]);
  });
});
