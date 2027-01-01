import { beforeEach, expect, it, vi } from "vitest";
import type { IExecutionContext } from "../../context/IExecutionContext";

vi.mock("../scfw/blocking", () => ({ ERROR_ON_BLOCK: "--error-on-block", requireWorkingScfw: vi.fn(), saysNotInstalled: () => false }));
const { seen } = vi.hoisted(() => ({ seen: [] as string[] }));
vi.mock("../../errors", async (original) => ({ ...await original<object>(), markInstallStarted: () => seen.push("marked") }));
vi.mock("../../utils/command", () => ({
  tryRunCommand: () => Boolean(seen.push("run")),
  runWithOutput: () => ({ success: Boolean(seen.push("run")), output: "" }),
}));

const { SCFWRunner } = await import("../scfw/SCFWRunner");
const { NpmInstallRunner } = await import("../npm/NpmInstallRunner");
const { BootstrapInstallRunner } = await import("../bootstrap/BootstrapInstallRunner");

const context = { cutoffIso: "2024-01-01T00:00:00.000Z" } as IExecutionContext;

beforeEach(() => {
  seen.length = 0;
});

it.each([
  ["scfw", () => new SCFWRunner(context).install(["vue@3.5.0"])],
  ["npm", () => new NpmInstallRunner(context).install(["vue@3.5.0"])],
  ["a fresh install", () => new BootstrapInstallRunner(context, false).run()],
  ["a fresh install by npm", () => new BootstrapInstallRunner(context, true).run()],
])("remembers that dependencies may have changed before %s runs", (_what, install) => {
  install();

  expect(seen).toStrictEqual(["marked", "run"]);
});
