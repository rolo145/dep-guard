import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("npm-check-updates", () => ({
  run: vi.fn(),
}));

import { NCURunner } from "../NCURunner";
import { run as ncuRun } from "npm-check-updates";

describe("NCURunner", () => {
  let runner: NCURunner;

  beforeEach(() => {
    vi.clearAllMocks();
    runner = new NCURunner();
  });

  describe("loadUpdates()", () => {
    it("calls ncu with correct options", async () => {
      vi.mocked(ncuRun).mockResolvedValue({ lodash: "5.0.0" });

      await runner.loadUpdates();

      expect(ncuRun).toHaveBeenCalledWith({
        packageFile: "package.json",
        upgrade: false,
        jsonUpgraded: true,
        filterResults: expect.any(Function),
      });
    });

    it("returns updates from ncu", async () => {
      const updates = { lodash: "5.0.0", express: "4.19.0" };
      vi.mocked(ncuRun).mockResolvedValue(updates);

      const { updates: result } = await runner.loadUpdates();

      expect(result).toStrictEqual(updates);
    });

    it("returns empty object when ncu returns null", async () => {
      vi.mocked(ncuRun).mockResolvedValue(null as any);

      const { updates: result } = await runner.loadUpdates();

      expect(result).toStrictEqual({});
    });

    it("returns empty object when ncu returns undefined", async () => {
      vi.mocked(ncuRun).mockResolvedValue(undefined);

      const { updates: result } = await runner.loadUpdates();

      expect(result).toStrictEqual({});
    });
  });

  it("remembers every package that was answered, also when there is nothing to update", async () => {
    vi.mocked(ncuRun).mockImplementation(async (options) => {
      // npm-check-updates drops what the filter refuses, so it has to let everything through
      expect(options!.filterResults!("lodash", {} as never)).toBeTruthy();
      return {};
    });

    expect((await runner.loadUpdates()).answered).toStrictEqual(new Set(["lodash"]));
  });
});
