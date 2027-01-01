import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

describe("reserveStdoutForJson()", () => {
  const { log, info } = console;
  const written = { stdout: "", stderr: "" };

  beforeEach(() => {
    vi.resetModules();
    written.stdout = "";
    written.stderr = "";
    vi.spyOn(process.stdout, "write").mockImplementation((text) => {
      written.stdout += String(text);
      return true;
    });
    vi.spyOn(console, "error").mockImplementation((text) => {
      written.stderr += String(text);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.assign(console, { log, info });
  });

  it("leaves only the JSON on stdout and sends the rest to stderr", async () => {
    const { reserveStdoutForJson, writeJson } = await import("../stdout");
    reserveStdoutForJson();
    const { logger } = await import("../../logger");

    logger.step(1, 9, "Checking for updates");
    writeJson({ ok: true });

    expect(JSON.parse(written.stdout)).toStrictEqual({ ok: true });
    expect(written.stderr).toContain("Checking for updates");
  });

  it("moves the output of commands to stderr, but only then", async () => {
    const { childStdio, reserveStdoutForJson } = await import("../stdout");

    expect(childStdio()).toBe("inherit");
    reserveStdoutForJson();
    expect(childStdio()).toStrictEqual(["inherit", 2, "inherit"]);
  });
});
