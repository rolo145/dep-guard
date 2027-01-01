/**
 * Programs
 *
 * Finds scfw and npm on PATH, but never in the project: a package or a repository could bring its own.
 *
 * @module utils/programs
 */
import fs from "fs";
import os from "os";
import path from "path";

const isWithin = (folder: string, other: string): boolean => {
  const way = path.relative(other, folder);
  return !way.startsWith("..") && !path.isAbsolute(way);
};

const realPath = (folder: string): string => {
  try {
    return fs.realpathSync.native(folder);
  } catch {
    return folder;
  }
};

/**
 * The folder of the whole project: the highest one with a package.json or a repository, below the home folder
 */
function findProject(): string {
  const home = realPath(os.homedir());
  const start = realPath(process.cwd());
  let project = start;
  for (let folder = start; folder !== home && folder !== path.dirname(folder); folder = path.dirname(folder)) {
    if (["package.json", ".git"].some((name) => fs.existsSync(path.join(folder, name)))) project = folder;
  }
  return project;
}

/** npx and npm scripts put node_modules/.bin first, and "." stands for wherever the command runs. */
function isTrusted(folder: string, project: string): boolean {
  if (!path.isAbsolute(folder)) return false;
  // Also where a link leads
  return [folder, realPath(folder)].every((place) =>
    !/[\\/]node_modules[\\/]\.bin[\\/]?$/.test(place) &&
    // Someone working right in their home folder has ~/.local/bin in it
    (isWithin(realPath(os.homedir()), project) || !isWithin(place, project)));
}

function trustedFolders(): string[] {
  const project = findProject();
  return (process.env.PATH ?? process.env.Path ?? "").split(path.delimiter).filter((folder) => isTrusted(folder, project));
}

/**
 * Finds a program
 *
 * @returns Its absolute path, null when there is none
 */
export function findProgram(name: string): string | null {
  const endings = process.platform === "win32" ? (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";") : [""];
  const project = findProject();
  const files = trustedFolders().flatMap((folder) => endings.map((ending) => path.join(folder, name + ending)));

  return files.find((file) => {
    try {
      fs.accessSync(file, fs.constants.X_OK);
      // The program itself can be a link into the project too
      return fs.statSync(file).isFile() && (isWithin(realPath(os.homedir()), project) || !isWithin(realPath(file), project));
    } catch {
      return false;
    }
  }) ?? null;
}

/**
 * The environment for a program, which looks for other programs itself: scfw for npm
 */
export function getSafeEnv(): NodeJS.ProcessEnv {
  const others = Object.entries(process.env).filter(([name]) => name.toUpperCase() !== "PATH");
  // Windows looks in the current folder first unless told not to
  return { ...Object.fromEntries(others), PATH: trustedFolders().join(path.delimiter), NoDefaultCurrentDirectoryInExePath: "1" };
}
