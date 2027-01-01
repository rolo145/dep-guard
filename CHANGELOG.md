## [2.0.0] - 2027-01-01

### Breaking

- Unknown options, and words that are not options for `install`, `update` and `quality`, end with an error. They were ignored
- `npq`, `scfw` and `update --dry-run` fail when something can't be checked: settings in the project's `.npmrc`, and for `scfw` also workspaces, `npm-shrinkwrap.json`, local files and some aliases. Add `--allow-unchecked` in a project you trust
- `install`, `update` and `add` ask more questions, all with No as the default
- Allowlist patterns that say nothing of their own before the first `*`, or would cover vulnerabilities or malware, no longer match
- scfw and npm are not taken from `node_modules/.bin`, so scfw has to be installed for the user or the system

### Security

- `install` looks up the age of the versions `package-lock.json` already holds. npm installs those as they are, whatever `--before` says, so a version published yesterday went in unnoticed. Versions that are too new, that the registry doesn't say anything about, or that come from elsewhere are listed and need a Yes. `update` and `add` do the same for what is not in `node_modules` yet
- `update` no longer offers a version older than the one in `package.json` or the lockfile, for example the vulnerable one before a security fix taken early
- `update` leaves out a package whose age it can't find out because the registry didn't answer. It used to offer the newest version as a safe one. `--dry-run --json` names them in the new `notChecked`
- `--days=30` works; it was ignored and the default of 7 days applied. Unknown options are refused, so a mistyped `--dry-run` doesn't start the real update, and `--days` takes whole numbers only
- dep-guard finds out whether scfw really sees what would be installed. With a local file, a private registry, workspaces or `npm-shrinkwrap.json` scfw checked nothing and installed, and dep-guard called it a success. Now it asks, and `dep-guard scfw` fails unless it gets `--allow-unchecked`
- Settings in the project's `.npmrc` that are not known to be harmless, such as another registry, a proxy or a program, are listed before npm is started, and need a Yes or `--allow-unchecked`
- A package installed under another name (`npm:` alias) is looked up under its real one, which scfw doesn't do
- `update` no longer makes npm-check-updates run git for dependencies or a `packageManager` from git, and no longer reads settings of yarn and pnpm
- scfw and npm are never taken from the project or from `node_modules/.bin`
- Addresses in `package.json` that the lockfile doesn't have, a lone `yarn.lock` and a package under another one's name are listed before an install. Addresses only a dependency asks for are refused by npm
- Names, versions and messages can't move the cursor, erase or add lines in the terminal
- Allowlist patterns have to say something before the first `*`, and don't cover vulnerabilities, malware or skipped checks
- NPQ findings of several lines are shown whole, a report it doesn't understand is not a pass, and neither is one without an answer from OSV

### Fixed

- `update` names the packages the registry didn't answer about, and ends with an error when it didn't answer at all, instead of "All dependencies are up to date!"
- Declining the install in `update` ends there. It went on and said "UPDATE COMPLETE"
- `install`, `update` and `quality` refuse words that are not options: `update dry-run` started the real update
- `update` can install a package of a private registry that `package.json` has with a range
- Cancelling after an install has run no longer says that nothing changed
- `add`: "Move to dependencies" moves a dev dependency, and a plain update leaves it where it is
- `add`: "Continue anyway" installs the version that is too new; npm refused it every time

[2.0.0]: https://github.com/rolo145/dep-guard/compare/v1.3.0...v2.0.0

---

## [1.3.0] - 2027-01-01

### Security

- An install that scfw blocks is no longer reported as successful: scfw 2.x and 3.x exit 0 after blocking a known malicious package, and dep-guard recognised only a declined warning. `install`, `add`, `update` and `scfw` now run it with `--error-on-block`, and first ask it for a dry run, so an scfw older than 2.2.0 or an npm it does not support stops the install instead of passing for one. **This needs scfw 2.2.0 or newer**
- `update` leaves out npm aliases and git, file and URL dependencies and says so. It looked them up in the registry by their local name, which can belong to someone else, and offered to replace them with that package
- The NPQ check runs the `npq` dep-guard ships with instead of the one on `PATH`, which a global install does not have

### Fixed

- `--json` prints only the JSON on stdout; progress and the output of commands go to stderr. `update --dry-run --json` answers also when there is nothing to update, and `scfw --json` for a package it refuses
- `update` no longer crashes on an outdated `packageManager` field or optional dependency; neither is offered, and the output says so

[1.3.0]: https://github.com/rolo145/dep-guard/compare/v1.2.1...v1.3.0

---

## [1.2.1] - 2026-12-28

### Security

- An NPQ check that fails to finish (crash, unresolvable version) is no longer reported as passed: `dep-guard npq --json` returns `passed: false` and `requiresUserDecision: true`, regardless of the allowlist, and interactive commands show it as failed before asking
- Checks NPQ could not evaluate (`NOT EVALUATED:`) now count as issues that need a decision
- Updated `npq` 3.27.4 → 3.27.9 and pinned patched `minimatch` (11.0.19) and `glob` (14.0.9) through `overrides`, resolving moderate advisories in this repository ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4), [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c)). npm ignores `overrides` of installed packages, so `npm audit` still reports them for users until `sigstore` and `cacache` update their dependencies
- Refreshed the lockfile for `http-cache-semantics` 4.3.0 ([GHSA-f27v-pv5m-c5g6](https://github.com/advisories/GHSA-f27v-pv5m-c5g6), high) and `semver` 7.8.6 ([GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6), moderate)

### CI

- macOS moved out of the per-PR CI into a separate `CI (macOS)` workflow that runs weekly and on demand — GitHub's hosted macOS runners were repeatedly unavailable, and a job cancelled in the queue failed the whole run

[1.2.1]: https://github.com/rolo145/dep-guard/compare/v1.2.0...v1.2.1

---

## [1.2.0] - 2026-12-03

### Security

- **Critical (Windows):** updated `cross-spawn` 7.0.6 → 7.1.2, fixing command injection through batch files such as `npm.cmd`, `npq.cmd` and `scfw.cmd` ([GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), [GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f), [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh)). Installed inside the 7-day safety buffer as a deliberate exception, after reviewing the source diff
- Package specs are now validated again right before `npm install` / `scfw run npm install`, so nothing but a plain package name and exact version can reach the command line, whichever workflow produced it
- Updated `npq` 3.19.1 → 3.27.4 and resolved transitive advisories in its `sigstore` chain (`sigstore`, `@sigstore/verify`, `@sigstore/core`, `ip-address`, `brace-expansion`) — including issues that weakened sigstore provenance verification
- Updated `@inquirer/prompts` 8.4.1 → 8.8.1
- `@types/cross-spawn` moved to `devDependencies` (no longer installed for users)

### Changed

- Runtime dependencies: `chalk` 5 → 6, `ora` 9 → 10, `npm-check-updates` 21 → 23
- Minimum Node.js is now **24.15.0** (required by `npm-check-updates` 23)
- Dev toolchain: TypeScript 6 → 7, vitest 4 → 5, tsup 8 → 9, `@types/node` 24.19

### CI

- Test matrix now covers Node 24 and 26 on Linux, Windows and macOS
- Added a production-dependency `npm audit` gate; actions pinned to commit SHAs

[1.2.0]: https://github.com/rolo145/dep-guard/compare/v1.1.2...v1.2.0

---

## [1.1.2] - 2026-06-25

### Documentation

- Corrected the version string in the README and noted cross-platform (macOS, Linux, Windows) support. No code changes from 1.1.1 — this patch only ships the updated README to the npm package page

[1.1.2]: https://github.com/rolo145/dep-guard/compare/v1.1.1...v1.1.2

---

## [1.1.1] - 2026-06-25

### Fixed

- **Windows compatibility** — `dep-guard` now works on Windows. External commands (`npm`, `npq`, `scfw`) are spawned through cross-spawn, which resolves the `.cmd` launchers Windows uses; previously every invocation failed immediately with a spawn error, starting with the prerequisite check

[1.1.1]: https://github.com/rolo145/dep-guard/compare/v1.1.0...v1.1.1

---

## [1.1.0] - 2026-04-23

### Added

- **Three standalone subcommands for automation:**
  - `dep-guard npq <package[@version]>` — Run an NPQ security check without installing; resolves the latest safe version when `@version` is omitted
  - `dep-guard scfw <package@version...>` — Install one or more packages directly via scfw
  - `dep-guard quality` — Run quality checks (lint, typecheck, test, build) standalone
- **`--json` output** on `npq`, `scfw`, `quality`, and `update --dry-run` for structured parsing in CI pipelines
- **Allowlist file** (`dep-guard-allowlist.json`) to pre-approve known NPQ warnings — supports `*` wildcards, case-insensitive matching; `requiresUserDecision: false` in JSON output signals automation can proceed without human input

### Fixed

- `dep-guard scfw` now rejects package specs without a version (e.g. `scfw lodash`) — previously forwarded bare names to npm, bypassing the safety buffer
- `SCFWRunner` now correctly reports `success: false` when scfw blocks an install due to CVEs — scfw exits 0 even when blocking, so output is now parsed for the block indicator
- `PackageResolverService` (used by `add` and `npq`) now sorts eligible versions by semver instead of publish date, fixing incorrect version selection on packages with parallel release branches
- `tryRunCommand` now throws a clear error when a required binary is not on PATH, instead of silently returning false
- `validateAndConfirm` now returns the actual `npqPassed` status — the install summary no longer falsely reports "NPQ passed" when the user overrode a failing check
- Registry errors during the update safety-buffer check now log at warning level (was `progress`, hidden in CI) so skipped buffers are always visible
- `--days 0` is now rejected with a clear error — minimum safety buffer is 1 day
- Malformed `package.json` now produces a friendly error instead of a raw `SyntaxError`
- `dep-guard install` now warns when `--lint`, `--typecheck`, `--test`, or `--build` flags are passed, as they have no effect on the install command
- Removed unreliable `NPQRunner.check()` and `checkBatch()` methods that reported pass/fail based on exit code (NPQ always exits 0 in dry-run mode)

[1.1.0]: https://github.com/rolo145/dep-guard/compare/v1.0.2...v1.1.0

---

## [1.0.2] - 2026-04-16

### Fixed

- Updated README to reflect current version

[1.0.2]: https://github.com/rolo145/dep-guard/compare/v1.0.1...v1.0.2

---

## [1.0.1] - 2026-04-11

### Fixed

- Fix version sorting to prevent downgrades on parallel release branches

[1.0.1]: https://github.com/rolo145/dep-guard/compare/v1.0.0...v1.0.1

---

## [1.0.0] - 2026-01-25

Initial stable release of **dep-guard**, a guardrail CLI for safer npm dependency management.

### Added

- **Three stable commands:**
  - `dep-guard install` – Fresh dependency install with security protections
  - `dep-guard update` – Safe dependency updates with guardrails
  - `dep-guard add <package>` – Securely add new dependencies

- **Security-first workflows:**
  - Supply Chain Firewall (`scfw`) integration (recommended)
  - NPQ security validation for all installs and updates
  - `--ignore-scripts` enforced by default
  - `--allow-npm-install` fallback when scfw is unavailable

- **Time-based safety buffer:**
  - Default 7-day delay for newly published versions
  - Customizable via `--days` flag

- **Update workflow:**
  - npm-check-updates integration
  - Interactive selection grouped by major/minor/patch
  - `--dry-run` mode to preview updates without installing

- **Quality gates (optional):**
  - Lint, typecheck, test, and build verification
  - Automatically skipped if scripts are missing

- **Add dependency workflow:**
  - Exact version pinning
  - Dev dependency support (`-D`)
  - Duplicate detection with user confirmation

### Notes

- dep-guard 1.0.0 defines a **stable CLI contract**
- Commands and flags are considered stable across 1.x releases
- Node.js 24+ is required

### Requirements

- Node.js >= 24
- npm

[1.0.0]: https://github.com/rolo145/dep-guard/releases/tag/v1.0.0
