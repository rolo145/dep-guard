import { beforeEach, expect, it, vi } from "vitest";
import type { IExecutionContext } from "../../../context/IExecutionContext";

const { check, ui } = vi.hoisted(() => ({
  check: vi.fn(),
  ui: { showCheckingAges: () => ({ stop: () => {} }), showAges: vi.fn(), showAgesNotChecked: vi.fn(), confirmOthers: vi.fn() },
}));
vi.mock("../LockfileAgeService", () => ({
  LockfileAgeService: class {
    check = check;
  },
}));
vi.mock("../LockfileAgeConfirmation", () => ({
  LockfileAgeConfirmation: class {
    constructor() {
      Object.assign(this, ui);
    }
  },
}));

const allowOtherSources = vi.hoisted(() => vi.fn());
vi.mock("../../../utils/npm", () => ({ allowOtherSources }));

const { LockfileCheckService } = await import("../LockfileCheckService");
const service = new LockfileCheckService({} as IExecutionContext);

beforeEach(() => {
  vi.clearAllMocks();
  check.mockResolvedValue({});
  ui.confirmOthers.mockResolvedValue(false);
});

it.each([true, false])("says whether the ages are fine: %s", async (isFine) => {
  ui.showAges.mockReturnValue(isFine);

  expect(await service.areAgesFine()).toBe(isFine);
  expect(check).toHaveBeenCalledWith(false);
});

it("is not fine when it can't be checked", async () => {
  check.mockRejectedValue(new Error("could not read package-lock.json"));
  expect(await service.areAgesFine()).toBeFalsy();
  expect(ui.showAgesNotChecked).toHaveBeenCalledWith("could not read package-lock.json");
});

it("before installing something else looks only at what is missing, and asks only when it isn't fine", async () => {
  ui.showAges.mockReturnValue(true);
  expect(await service.allowOthers()).toBeTruthy();
  expect(check).toHaveBeenCalledWith(true);
  expect(ui.confirmOthers).not.toHaveBeenCalled();

  ui.showAges.mockReturnValue(false);
  expect(await service.allowOthers()).toBeFalsy();
  ui.confirmOthers.mockResolvedValue(true);
  expect(await service.allowOthers()).toBeTruthy();
});

it("says it differently when nothing could be checked", async () => {
  check.mockRejectedValue(new Error("no lockfile"));
  await service.allowOthers();
  expect(ui.confirmOthers).toHaveBeenLastCalledWith(true);

  check.mockResolvedValue({});
  ui.showAges.mockReturnValue(false);
  await service.allowOthers();
  expect(ui.confirmOthers).toHaveBeenLastCalledWith(false);
});

it("lets npm go elsewhere only after a Yes, and only when something like that was listed", async () => {
  ui.showAges.mockReturnValue(false);
  check.mockResolvedValue({ hasIndirect: true });
  await service.allowOthers();
  ui.confirmOthers.mockResolvedValue(true);
  check.mockResolvedValue({ hasIndirect: false });
  await service.allowOthers();
  expect(allowOtherSources).not.toHaveBeenCalled();

  check.mockResolvedValue({ hasIndirect: true });
  await service.allowOthers();
  expect(allowOtherSources).toHaveBeenCalledOnce();
});
