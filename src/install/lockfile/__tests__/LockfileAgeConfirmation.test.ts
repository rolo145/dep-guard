import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../logger", () => ({ logger: { info: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@inquirer/prompts", () => ({ confirm: vi.fn() }));

import { confirm } from "@inquirer/prompts";
import type { IExecutionContext } from "../../../context/IExecutionContext";
import { logger } from "../../../logger";
import { LockfileAgeConfirmation } from "../LockfileAgeConfirmation";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("the age of locked versions", () => {
  const ages = { checked: 3, tooNew: [], unknown: [], elsewhere: {}, hasIndirect: false };
  const confirmation = new LockfileAgeConfirmation({ ...({} as IExecutionContext), days: 7 });

  it("is fine when nothing is new, and promises nothing when nothing was checked", () => {
    expect(confirmation.showAges(ages)).toBeTruthy();
    expect(logger.success).toHaveBeenCalledOnce();
    expect(confirmation.showAges({ ...ages, checked: 0 })).toBeTruthy();
    expect(logger.success).toHaveBeenCalledOnce();
  });

  it("says where a package from elsewhere comes from, and only how many when there are a lot", () => {
    const names = Array.from({ length: 12 }, (_item, index) => `p${index}`);

    expect(confirmation.showAges({ ...ages, elsewhere: { "npm.example.com": names } })).toBeFalsy();
    expect(logger.warning).toHaveBeenCalledWith(expect.stringMatching(/npm\.example\.com.*p9 and 2 more$/));
  });

  it.each([
    ["too new", { tooNew: [{ spec: "vue@3.5.0", publishedAt: "2027-01-01T10:00:00Z" }] }],
    ["unknown", { unknown: ["vue@3.5.0"] }],
  ])("is not fine with a version %s", (_what, found) => {
    expect(confirmation.showAges({ ...ages, ...found })).toBeFalsy();
  });

  it("asks about what would come along, with No as the default", async () => {
    vi.mocked(confirm).mockResolvedValue(false);

    expect(await confirmation.confirmOthers()).toBeFalsy();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ default: false }));
  });
});
