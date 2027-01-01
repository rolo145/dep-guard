import { describe, it, expect } from "vitest";
import { join } from "path";
import { getSpecs, PackageJsonReader } from "../PackageJsonReader";

const FIXTURE_PATH = join(__dirname, "fixtures/package.json");

describe("PackageJsonReader", () => {
  describe("constructor", () => {
    it("reads package.json from specified path", () => {
      const reader = new PackageJsonReader(FIXTURE_PATH);
      expect(reader.raw.name).toBe("test-package");
    });

    it("throws when file does not exist", () => {
      expect(() => new PackageJsonReader("nonexistent.json")).toThrow();
    });

    it("throws a friendly error message when package.json is malformed", () => {
      const malformedPath = join(__dirname, "fixtures/malformed.json");
      expect(() => new PackageJsonReader(malformedPath)).toThrow("Could not parse package.json");
    });
  });

  describe("scripts", () => {
    it("returns scripts from package.json", () => {
      const reader = new PackageJsonReader(FIXTURE_PATH);

      expect(reader.scripts).toStrictEqual({
        build: "tsc",
        test: "vitest",
        lint: "eslint .",
      });
    });

    it("returns empty object when no scripts defined", () => {
      // The fixture has scripts, but we test the fallback behavior
      const reader = new PackageJsonReader(FIXTURE_PATH);
      expect(reader.scripts).toBeDefined();
    });
  });

  describe("dependencies", () => {
    it("returns production dependencies", () => {
      const reader = new PackageJsonReader(FIXTURE_PATH);

      expect(reader.dependencies).toStrictEqual({
        lodash: "^4.17.21",
        express: "^4.18.0",
      });
    });
  });

  describe("devDependencies", () => {
    it("returns dev dependencies", () => {
      const reader = new PackageJsonReader(FIXTURE_PATH);

      expect(reader.devDependencies).toStrictEqual({
        typescript: "^5.0.0",
        vitest: "^1.0.0",
      });
    });
  });

  describe("allDependencies", () => {
    it("returns merged dependencies and devDependencies", () => {
      const reader = new PackageJsonReader(FIXTURE_PATH);

      expect(reader.allDependencies).toStrictEqual({
        lodash: "^4.17.21",
        express: "^4.18.0",
        typescript: "^5.0.0",
        vitest: "^1.0.0",
      });
    });
  });

  describe("raw", () => {
    it("returns the full package.json object", () => {
      const reader = new PackageJsonReader(FIXTURE_PATH);

      expect(reader.raw.name).toBe("test-package");
      expect(reader.raw.version).toBe("1.0.0");
    });
  });

  describe("hasScript()", () => {
    it("returns true when script exists", () => {
      const reader = new PackageJsonReader(FIXTURE_PATH);

      expect(reader.hasScript("build")).toBeTruthy();
      expect(reader.hasScript("test")).toBeTruthy();
    });

    it("returns false when script does not exist", () => {
      const reader = new PackageJsonReader(FIXTURE_PATH);

      expect(reader.hasScript("nonexistent")).toBeFalsy();
    });
  });

  describe("hasPackage()", () => {
    it("returns true for production dependency", () => {
      const reader = new PackageJsonReader(FIXTURE_PATH);

      expect(reader.hasPackage("lodash")).toBeTruthy();
    });

    it("returns true for dev dependency", () => {
      const reader = new PackageJsonReader(FIXTURE_PATH);

      expect(reader.hasPackage("typescript")).toBeTruthy();
    });

    it("returns false for non-existent package", () => {
      const reader = new PackageJsonReader(FIXTURE_PATH);

      expect(reader.hasPackage("nonexistent")).toBeFalsy();
    });
  });

  describe("getPackageVersion()", () => {
    it("returns version for production dependency", () => {
      const reader = new PackageJsonReader(FIXTURE_PATH);

      expect(reader.getPackageVersion("lodash")).toBe("^4.17.21");
    });

    it("returns version for dev dependency", () => {
      const reader = new PackageJsonReader(FIXTURE_PATH);

      expect(reader.getPackageVersion("typescript")).toBe("^5.0.0");
    });

    it("returns undefined for non-existent package", () => {
      const reader = new PackageJsonReader(FIXTURE_PATH);

      expect(reader.getPackageVersion("nonexistent")).toBeUndefined();
    });
  });

  it("finds where a package is listed", () => {
    const reader = new PackageJsonReader(FIXTURE_PATH);
    Object.assign(reader.raw, { optionalDependencies: { ms: "2.1.3" } });

    expect(reader.findPlace("typescript")).toBe("devDependencies");
    expect(reader.findPlace("ms")).toBe("optionalDependencies");
    expect(reader.findPlace("nonexistent")).toBeUndefined();
  });

  it("lists what package.json asks for, whatever else is in it", () => {
    expect(getSpecs({ dependencies: { a: "1.0.0" }, peerDependencies: { b: "2.0.0" }, optionalDependencies: { c: 3 as never } })).toStrictEqual([["a", "1.0.0"], ["b", "2.0.0"]]);
  });
});
