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
  showSafeUpdates: vi.fn(),
  showGroupSummary: vi.fn(),
  promptSelection: vi.fn(),
};

const mockRegistryInstance = {
  filterUpdatesByAge: vi.fn(),
  notChecked: [] as string[],
};

const { askNpm } = vi.hoisted(() => ({ askNpm: vi.fn() }));
vi.mock("../../utils/command", () => ({ runWithOutput: askNpm }));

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
    askNpm.mockReturnValue({ success: true, output: "" });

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
      mockRunnerInstance.loadUpdates.mockResolvedValue({});

      await service.loadUpdates();

      expect(mockConfirmationInstance.showQueryingUpdates).toHaveBeenCalled();
    });

    it("stops spinner after loading", async () => {
      mockRunnerInstance.loadUpdates.mockResolvedValue({});

      await service.loadUpdates();

      expect(mockSpinner.stop).toHaveBeenCalled();
    });

    it("returns updates from runner", async () => {
      const updates = { lodash: "5.0.0" };
      mockRunnerInstance.loadUpdates.mockResolvedValue(updates);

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
      mockRunnerInstance.loadUpdates.mockResolvedValue({ foo: "2.0.0", lodash: "5.0.0" });

      expect(await service.loadUpdates()).toStrictEqual({ lodash: "5.0.0" });
      expect(mockConfirmationInstance.showLeftOut).toHaveBeenCalledWith("foo", spec);
    });

    it("leaves out what is not a dependency, such as packageManager, and says so", async () => {
      mockRunnerInstance.loadUpdates.mockResolvedValue({ npm: "12.0.0", lodash: "5.0.0" });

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

  describe("when npm-check-updates finds nothing", () => {
    beforeEach(() => {
      mockRunnerInstance.loadUpdates.mockResolvedValue({});
    });

    it.each([
      ["has the package", { success: true, output: "4.17.21" }],
      ["doesn't have it", { success: false, output: "npm error code E404" }],
    ])("believes it when the registry %s", async (_what, answer) => {
      askNpm.mockReturnValue(answer);

      expect(await service.loadUpdates()).toStrictEqual({});
    });

    it.each(["ECONNREFUSED", "E429", "E500", "ETIMEDOUT"])("doesn't say up to date after %s", async (code) => {
      askNpm.mockReturnValue({ success: false, output: `npm error code ${code}` });

      await expect(service.loadUpdates()).rejects.toThrow("The npm registry didn't answer");
    });

    it("asks nothing when there is something to update or nothing to ask for", async () => {
      mockRunnerInstance.loadUpdates.mockResolvedValue({ lodash: "^5.0.0" });
      await service.loadUpdates();
      mockRunnerInstance.loadUpdates.mockResolvedValue({});
      mockContext.allDependencies.lodash = "github:me/lodash";
      await service.loadUpdates();

      expect(askNpm).not.toHaveBeenCalled();
    });
  });
});
