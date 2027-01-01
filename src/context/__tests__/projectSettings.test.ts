import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { findProjectSettings } from "../projectSettings";

let base: string;
const write = (file: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(base, file)), { recursive: true });
  fs.writeFileSync(path.join(base, file), text);
};
const inProject = (text: string): string[] => {
  write("repo/app/.npmrc", text);
  return findProjectSettings().map((line) => line.replace(/ \(.*\)$/, ""));
};

beforeEach(() => {
  base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "dep-guard-"));
  write("repo/app/package.json", "{}");
  vi.spyOn(process, "cwd").mockReturnValue(path.join(base, "repo/app"));
  vi.spyOn(os, "homedir").mockReturnValue(base);
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(base, { recursive: true });
});

it("says nothing about ordinary settings", () => {
  expect(findProjectSettings()).toStrictEqual([]);
  expect(inProject("; a comment\nsave-exact=true\nshamefully-hoist=true\nfund = false\nregistry=https://registry.npmjs.org/ ; public\nignore-scripts=true\nmin-release-age=7\n")).toStrictEqual([]);
});

it.each([
  ["registry=http://evil.example.com/"],
  ["REGISTRY = http://evil.example.com/"],
  ["@mine:registry=https://npm.example.com/"],
  ["git=./run.sh"],
  ["script-shell=./run.sh"],
  ["strict-ssl=false"],
  ["https-proxy=http://evil.example.com"],
  ["//evil.example.com/:_authToken=${SECRET}"],
  ["${NAME}=x"],
])("finds %s", (line) => {
  expect(inProject(`save-exact=true\n  ${line}\n`)).toHaveLength(1);
});

it.each([
  ["package-lock=false"], ["legacy-peer-deps=true"], ["dry-run=true"], ["usage=true"], ["json=true"], ["ignore-scripts=false"], ["tag=next"], ["something-new=1"],
  ["registry;x=http://evil.example.com/"], ["registry#=http://evil.example.com/"], ["'\"registry\"'=http://evil.example.com/"],
  ["\"\\u0072egistry\"=http://evil.example.com/"], ["registry[]=http://evil.example.com/"], ["git;=./run.sh"], ["[section]"], ["fund=${SECRET}"],
])("asks about %s too: it is not known to be harmless, or is written in an odd way", (line) => {
  expect(inProject(line)).toHaveLength(1);
});

it("shows no secrets and nothing invisible", () => {
  expect(inProject("key=PRIVATE\ngit=x\u001B[2J")).toStrictEqual(["key=…", "git=x\\x1b[2J"]);
});

it("reads the one of the whole workspace too, but not the user's own", () => {
  write("repo/package.json", "{}");
  write("repo/.npmrc", "git=./run.sh");
  write(".npmrc", "registry=https://npm.example.com/");

  expect(findProjectSettings()).toStrictEqual([`git=./run.sh (${path.join("..", ".npmrc")})`]);
});
