import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { afterAll, beforeAll, expect, it } from "vitest";
import { findProgram } from "../utils/programs";

/** The real command, in a project that brings programs of its own. What is looked up first differs by system. */
const root = fileURLToPath(new URL("../../", import.meta.url));
const built = path.join(root, "node_modules/.cache/dep-guard-test");
const ran = (): string[] => fs.readdirSync(project).filter((name) => name.startsWith("ran-"));
let project: string;

beforeAll(() => {
  const tsup = path.join(root, "node_modules/tsup/dist/cli-default.js");
  const { status, stderr } = spawnSync(process.execPath, [tsup, "--out-dir", built], { cwd: root, encoding: "utf8" });
  if (status !== 0) throw new Error(stderr);

  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "dep-guard-"));
  fs.writeFileSync(path.join(project, "package.json"), JSON.stringify({ name: "t", version: "1.0.0" }));
  fs.mkdirSync(path.join(project, "node_modules/.bin"), { recursive: true });
  for (const name of ["scfw", "npm", "git", "node"]) {
    for (const folder of ["", "node_modules/.bin"]) {
      fs.writeFileSync(path.join(project, folder, name), `#!/bin/sh\ntouch "${project}/ran-${name}"\n`, { mode: 0o755 });
      fs.writeFileSync(path.join(project, folder, `${name}.cmd`), `@echo off\r\necho x> "${project}\\ran-${name}"\r\n`);
    }
  }
}, 60_000);

afterAll(() => {
  fs.rmSync(project, { recursive: true, force: true });
  fs.rmSync(built, { recursive: true, force: true });
});

it("runs the real npm and none of the programs in the project", () => {
  const real = path.dirname(findProgram("npm")!);
  const PATH = [".", "", project, path.join(project, "node_modules/.bin"), real].join(path.delimiter);
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== "PATH"));

  const { stdout, stderr } = spawnSync(process.execPath, [path.join(built, "index.js"), "install", "--allow-npm-install"], {
    cwd: project, env: { ...env, PATH }, encoding: "utf8", input: "", timeout: 30_000,
  });

  // The scfw in the project doesn't count as installed, and npm answered where the project is
  expect(stdout + stderr).toContain("fallback mode");
  expect(stdout + stderr).toContain("Fresh install from package.json");
  expect(stdout + stderr).not.toContain("npm didn't say");
  expect(ran()).toStrictEqual([]);
}, 60_000);
