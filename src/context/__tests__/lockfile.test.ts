import fs from "fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readLockedPackages } from "../lockfile";

const give = (files: Record<string, string>): void => {
  vi.spyOn(fs, "existsSync").mockImplementation((path) => String(path) in files);
  vi.spyOn(fs, "readFileSync").mockImplementation((path) => files[String(path)]);
};
const lock = (version: string): string => JSON.stringify({ packages: { "node_modules/vue": { version } } });

describe("readLockedPackages()", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads the file npm uses", () => {
    give({ "package-lock.json": lock("1.0.0"), "npm-shrinkwrap.json": lock("2.0.0") });

    expect(readLockedPackages()).toStrictEqual({ "node_modules/vue": { version: "2.0.0" } });
  });

  it("gives null without one", () => {
    give({});

    expect(readLockedPackages()).toBeNull();
  });

  it.each([["broken", "{", "Could not read"], ["from npm 6", "{\"dependencies\":{}}", "old format"]])("refuses one that is %s", (_what, content, message) => {
    give({ "package-lock.json": content });

    expect(() => readLockedPackages()).toThrow(message);
  });
});
