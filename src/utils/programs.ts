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

/** npx and npm scripts put node_modules/.bin first, and "." stands for wherever the command runs. */
function isTrusted(folder: string): boolean {
  if (!path.isAbsolute(folder) || /[\\/]node_modules[\\/]\.bin[\\/]?$/.test(folder)) return false;
  const project = process.cwd();
  // Someone working right in their home folder has ~/.local/bin in it
  return isWithin(os.homedir(), project) || !isWithin(folder, project);
}

const trustedFolders = (): string[] => (process.env.PATH ?? process.env.Path ?? "").split(path.delimiter).filter(isTrusted);

/**
 * Finds a program
 *
 * @returns Its absolute path, null when there is none
 */
export function findProgram(name: string): string | null {
  const endings = process.platform === "win32" ? (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";") : [""];
  const files = trustedFolders().flatMap((folder) => endings.map((ending) => path.join(folder, name + ending)));

  return files.find((file) => {
    try {
      fs.accessSync(file, fs.constants.X_OK);
      return fs.statSync(file).isFile();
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
