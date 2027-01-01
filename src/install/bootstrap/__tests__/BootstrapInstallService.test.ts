import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockRunnerInstance = {
  run: vi.fn(),
};

const mockConfirmationInstance = {
  showHeader: vi.fn(),
  showCheckingAges: vi.fn(() => ({ stop: vi.fn() })),
  showAges: vi.fn(),
  showAgesNotChecked: vi.fn(),
  confirmRun: vi.fn(),
  showProgress: vi.fn(),
  showSuccess: vi.fn(),
  showFailure: vi.fn(),
};

const { checkAges } = vi.hoisted(() => ({ checkAges: vi.fn() }));
vi.mock("../LockfileAgeService", () => ({
  LockfileAgeService: class {
    check = checkAges;
  },
}));

vi.mock("../BootstrapInstallRunner", () => ({
  BootstrapInstallRunner: class {
    run = mockRunnerInstance.run;
  },
}));

vi.mock("../BootstrapInstallConfirmation", () => ({
  BootstrapInstallConfirmation: class {
    showHeader = mockConfirmationInstance.showHeader;
    showCheckingAges = mockConfirmationInstance.showCheckingAges;
    showAges = mockConfirmationInstance.showAges;
    showAgesNotChecked = mockConfirmationInstance.showAgesNotChecked;
    confirmRun = mockConfirmationInstance.confirmRun;
    showProgress = mockConfirmationInstance.showProgress;
    showSuccess = mockConfirmationInstance.showSuccess;
    showFailure = mockConfirmationInstance.showFailure;
  },
}));

import { BootstrapInstallService } from "../BootstrapInstallService";
import type { IExecutionContext } from "../../../context/IExecutionContext";

describe("BootstrapInstallService", () => {
  let service: BootstrapInstallService;
  let mockExit: ReturnType<typeof vi.spyOn>;
  let mockSpinner: { succeed: ReturnType<typeof vi.fn>; fail: ReturnType<typeof vi.fn> };
  let mockContext: IExecutionContext;

  beforeEach(() => {
    vi.clearAllMocks();

    mockSpinner = { succeed: vi.fn(), fail: vi.fn() };
    mockConfirmationInstance.showProgress.mockReturnValue(mockSpinner);

    mockExit = vi.spyOn(process, "exit").mockImplementation((code) => {
      throw new Error(`process.exit(${code})`);
    });

    // Create mock context with test cutoff date
    const testCutoff = new Date("2024-01-15");
    mockContext = {
      days: 7,
      cutoff: testCutoff,
      cutoffIso: testCutoff.toISOString(),
      scriptNames: {
        lint: "lint",
        typecheck: "typecheck",
        test: "test",
        build: "build",
      },
      scripts: {},
      allDependencies: {},
      dependencies: {},
      devDependencies: {},
      raw: { name: "test", version: "1.0.0" },
      hasScript: vi.fn(),
      hasPackage: vi.fn(),
      getPackageVersion: vi.fn(),
    };

    service = new BootstrapInstallService(mockContext, false); // useNpmFallback = false
  });

  afterEach(() => {
    mockExit.mockRestore();
  });

  describe("run()", () => {
    it("shows header", async () => {
      mockConfirmationInstance.confirmRun.mockResolvedValue(false);

      await service.run();

      expect(mockConfirmationInstance.showHeader).toHaveBeenCalled();
    });

    it("prompts for confirmation", async () => {
      mockConfirmationInstance.confirmRun.mockResolvedValue(false);

      await service.run();

      expect(mockConfirmationInstance.confirmRun).toHaveBeenCalled();
    });

    it("returns null when user declines", async () => {
      mockConfirmationInstance.confirmRun.mockResolvedValue(false);

      const result = await service.run();

      expect(result).toBeNull();
      expect(mockRunnerInstance.run).not.toHaveBeenCalled();
    });

    it("runs install when user confirms", async () => {
      mockConfirmationInstance.confirmRun.mockResolvedValue(true);
      mockRunnerInstance.run.mockReturnValue({ success: true });

      await service.run();

      expect(mockRunnerInstance.run).toHaveBeenCalled();
    });

    it("shows install progress spinner", async () => {
      mockConfirmationInstance.confirmRun.mockResolvedValue(true);
      mockRunnerInstance.run.mockReturnValue({ success: true });

      await service.run();

      expect(mockConfirmationInstance.showProgress).toHaveBeenCalled();
    });

    it("shows success when installation succeeds", async () => {
      mockConfirmationInstance.confirmRun.mockResolvedValue(true);
      mockRunnerInstance.run.mockReturnValue({ success: true });

      await service.run();

      expect(mockConfirmationInstance.showSuccess).toHaveBeenCalledWith(mockSpinner);
    });

    it("returns true when installation succeeds", async () => {
      mockConfirmationInstance.confirmRun.mockResolvedValue(true);
      mockRunnerInstance.run.mockReturnValue({ success: true });

      const result = await service.run();

      expect(result).toBeTruthy();
    });

    it("shows failure when installation fails", async () => {
      mockConfirmationInstance.confirmRun.mockResolvedValue(true);
      mockRunnerInstance.run.mockReturnValue({ success: false });

      await expect(service.run()).rejects.toThrow();

      expect(mockConfirmationInstance.showFailure).toHaveBeenCalledWith(mockSpinner);
    });

    it("throws InstallationFailureError when installation fails", async () => {
      mockConfirmationInstance.confirmRun.mockResolvedValue(true);
      mockRunnerInstance.run.mockReturnValue({ success: false });

      await expect(service.run()).rejects.toThrow("Bootstrap installation failed");
    });

    it("does not show success/failure when user declines", async () => {
      mockConfirmationInstance.confirmRun.mockResolvedValue(false);

      await service.run();

      expect(mockConfirmationInstance.showSuccess).not.toHaveBeenCalled();
      expect(mockConfirmationInstance.showFailure).not.toHaveBeenCalled();
    });

    it("does not show progress spinner when user declines", async () => {
      mockConfirmationInstance.confirmRun.mockResolvedValue(false);

      await service.run();

      expect(mockConfirmationInstance.showProgress).not.toHaveBeenCalled();
    });
  });

  describe("with npm fallback", () => {
    beforeEach(() => {
      service = new BootstrapInstallService(mockContext, true); // useNpmFallback = true
    });

    it("creates service with npm fallback", async () => {
      mockConfirmationInstance.confirmRun.mockResolvedValue(true);
      mockRunnerInstance.run.mockReturnValue({ success: true });

      await service.run();

      // Service should work the same way, just with different runner/confirmation behavior
      expect(mockRunnerInstance.run).toHaveBeenCalled();
    });
  });

  describe("the age of locked versions", () => {
    const AGES = { checked: 1, tooNew: [], unknown: [], elsewhere: {} };

    beforeEach(() => {
      mockConfirmationInstance.confirmRun.mockResolvedValue(false);
    });

    it.each([true, false])("decides how the question is asked: %s", async (isFine) => {
      checkAges.mockResolvedValue(AGES);
      mockConfirmationInstance.showAges.mockReturnValue(isFine);

      await service.run();

      expect(mockConfirmationInstance.confirmRun).toHaveBeenCalledWith(isFine);
    });

    it("doesn't matter without a lockfile", async () => {
      checkAges.mockResolvedValue(null);

      await service.run();

      expect(mockConfirmationInstance.confirmRun).toHaveBeenCalledWith(true);
    });

    it("is not taken for fine when it can't be checked", async () => {
      checkAges.mockRejectedValue(new Error("Could not read package-lock.json"));

      await service.run();

      expect(mockConfirmationInstance.showAgesNotChecked).toHaveBeenCalledWith("Could not read package-lock.json");
      expect(mockConfirmationInstance.confirmRun).toHaveBeenCalledWith(false);
    });
  });
});
