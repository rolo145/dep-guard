import { confirm } from "@inquirer/prompts";
import { beforeEach, expect, it, vi } from "vitest";
import { allowProjectSettings } from "../projectSettingsGuard";

const { settings } = vi.hoisted(() => ({ settings: { found: [] as string[] } }));
vi.mock("../../context/projectSettings", () => ({ findProjectSettings: () => settings.found }));
vi.mock("../../logger", () => ({ logger: { warning: vi.fn(), info: vi.fn() } }));
vi.mock("@inquirer/prompts", () => ({ confirm: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  settings.found = ["git=./run.sh (.npmrc)"];
});

it("asks nothing when there is nothing to ask about", async () => {
  settings.found = [];

  expect(await allowProjectSettings({ canAsk: true, isAllowed: false })).toBeTruthy();
  expect(confirm).not.toHaveBeenCalled();
});

it.each([true, false])("goes by the answer, with No as the default: %s", async (answer) => {
  vi.mocked(confirm).mockResolvedValue(answer);

  expect(await allowProjectSettings({ canAsk: true, isAllowed: false })).toBe(answer);
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ default: false }));
});

it("fails when nobody can be asked, unless an option answers", async () => {
  await expect(allowProjectSettings({ canAsk: false, isAllowed: false })).rejects.toThrow("git=./run.sh");
  expect(await allowProjectSettings({ canAsk: false, isAllowed: true })).toBeTruthy();
});
