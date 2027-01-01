# dep-guard

Guardrail CLI for safer npm dependency management.  
dep-guard provides secure workflows for installing, updating, and adding npm dependencies with built-in security checks and time-based safety buffers.

> dep-guard is intentionally opinionated: it favors security and explicit decisions over speed and convenience.

This is a **stable (2.0.0)** release. Commands and flags are considered stable across 2.x versions.

---

## Quick Start

```bash
npm install -g @roland.botka/dep-guard
dep-guard update --dry-run
```

---

## AI Update

A **dep-guard-update skill** is available for AI coding agents (Claude Code and others). It turns dep-guard into a guided, conversational dependency update workflow — the agent discovers available updates, runs security checks, explains risks in plain language, and installs only what you approve.

**What the skill does:**

- Runs `dep-guard update --dry-run --json` and presents updates as a numbered list
- Runs `dep-guard npq` for each selected package and explains each warning in plain language (low / medium / high risk)
- Distinguishes allowlisted warnings (proceed silently) from genuine issues (wait for approval)
- Installs approved packages via `dep-guard scfw` and handles supply chain blocks with context
- Optionally runs `dep-guard quality` and reports results

**Get the skill:** [github.com/rolo145/rolo-skills](https://github.com/rolo145/rolo-skills)

**Usage in Claude Code:**

```
/dep-guard-update
```

The skill file can be installed from the repository above and invoked as a slash command in any Claude Code session.

---

## Key Features

🔒 **Security-First**
- Integration with [scfw](https://github.com/DataDog/supply-chain-firewall) (Supply Chain Firewall)
- NPQ security checks for every package
- Time-based safety buffer (default: 7 days)
- All installs run with `--ignore-scripts` by default

🎯 **Interactive & User-Friendly**
- Interactive package selection (checkboxes)
- Clear confirmation prompts at every step
- Dry-run mode to preview updates safely
- Helpful, actionable error messages

✅ **Quality Gates (Optional)**
- Lint, typecheck, test, and build verification
- Configurable script names
- Graceful skips for missing scripts

📦 **Exact Version Management**
- All installs use `--save-exact` (no `^` or `~`)
- Reproducible dependency trees
- New versions come in only when they are older than the safety buffer

🤖 **Automation-Friendly**
- Standalone subcommands for each pipeline stage
- `--json` output on all subcommands for structured parsing
- Allowlist file to pre-approve known NPQ warnings
- [AI agent skill](#ai-update) for guided dependency updates in Claude Code

---

## Commands

### `dep-guard install`

Fresh install of all dependencies from `package.json`:

- Uses `scfw run npm install --ignore-scripts --before <date>`
- Falls back to `npm install` with the same flags when `--allow-npm-install` is used
- Applies the safety buffer (default: 7 days) to every version npm looks up, and brings `package-lock.json` in line with `package.json`
- npm installs what `package-lock.json` already holds as it is, so dep-guard looks up the age of those versions first. When some are too new, or the registry doesn't say, it lists them and asks, with No as the default
- Versions from elsewhere (git, a URL, another registry) are listed with where they come from, and need a Yes too: their age can't be checked

---

### `dep-guard update`

Safe dependency updates with multiple guardrails.

**Workflow:**
1. Check for updates via npm-check-updates
2. Apply safety buffer (exclude versions < 7 days old, and never offer a version older than yours)
3. Group updates by Major / Minor / Patch
4. Interactive selection
5. NPQ security validation
6. Secure installation via scfw, after a look at the age of what else `package-lock.json` would bring in
7. Clean reinstall (`npm ci --ignore-scripts`)
8. Optional quality checks
9. Optional build verification

**Highlights:**
- Interactive update selection
- Per-package NPQ validation
- `--dry-run --json` mode outputs structured update list for automation; `notChecked` names packages left out because the registry didn't say whether there is an update, or how old it is
- Packages that are not in the public registry are offered with a warning: their age can't be checked here
- Aliases (`npm:`), git, file and URL dependencies are listed as skipped: update them by hand
- User can cancel at any point (Ctrl+C)

---

### `dep-guard add <package>`

Add a new dependency with security validation:

- Resolves user-specified or latest safe version
- Applies safety buffer (default: 7 days)
- Detects existing dependencies (update / move / keep / cancel)
- A version inside the safety buffer can be taken after a question; what it depends on can then be as new as it is
- NPQ security validation before install
- Looks at the age of what else `package-lock.json` would bring in, and asks when it is too new
- Installs with `--save-exact`
- Supports dev dependencies via `-D`
- One package per invocation

---

### `dep-guard npq <package[@version]>`

Run an NPQ security check on a single package without installing it. If `@version` is omitted, the latest safe version (per the safety buffer) is resolved automatically.

- Checks against the [allowlist file](#allowlist) — known-safe warnings skip user confirmation
- `--json` outputs structured results for automation

**JSON output:**
```json
{
  "package": "lodash@4.17.21",
  "passed": false,
  "requiresUserDecision": true,
  "issues": [
    "Supply Chain Security - 3 vulnerabilities found by OSV for lodash",
    "Supply Chain Security - Unable to verify provenance: the package was published without any attestations"
  ],
  "allowlisted": []
}
```

- `passed: true` — no issues found
- `requiresUserDecision: false` — issues exist but all are in the allowlist; proceed automatically
- `requiresUserDecision: true` — unrecognized issues, or NPQ could not finish the check; show to user before proceeding

---

### `dep-guard scfw <package@version...>`

Install one or more packages via scfw (Supply Chain Firewall).

- `--json` outputs a structured result
- Multiple packages can be passed in a single invocation
- Doesn't ask anything, so it doesn't check what else `package-lock.json` brings in: run `install` first on a project you don't know

**JSON output:**
```json
{
  "success": true,
  "packages": ["lodash@4.17.21", "chalk@5.3.0"],
  "error": null,
  "unchecked": null
}
```

---

### `dep-guard quality`

Run quality checks (lint, typecheck, test, build) standalone.

- Only runs checks that have a matching npm script
- Checks with no matching script are reported as skipped (not failures)
- `--json` outputs per-check results

**JSON output:**
```json
{
  "success": true,
  "checks": {
    "lint":      { "ran": true,  "passed": true,  "skipped": false },
    "typecheck": { "ran": true,  "passed": true,  "skipped": false },
    "test":      { "ran": true,  "passed": false, "skipped": false },
    "build":     { "ran": false, "passed": null,  "skipped": true  }
  }
}
```

---

## Allowlist

The allowlist file (`dep-guard-allowlist.json`) maps package names to NPQ warning patterns that your project has accepted. When all issues for a package are allowlisted, `dep-guard npq` sets `requiresUserDecision: false` so automation can proceed without human input.

**Example:**
```json
{
  "lodash": [
    "Supply Chain Security - Unable to verify provenance: *"
  ],
  "chalk": [
    "Package Health - Detected an old package: *"
  ]
}
```

- Patterns support `*` as a wildcard for variable text (e.g. day counts, version numbers) after at least 8 characters of the message itself
- Known vulnerabilities and malware are matched only word by word, and a check NPQ could not do (`NOT EVALUATED`) never
- Matching is case-insensitive
- Place the file in your project root

---

## Requirements

- Node.js **>= 24.15**
- npm
- Works on macOS, Linux, and Windows
- **scfw** (Supply Chain Firewall) — **strongly recommended**
  - Install via `pipx install scfw` (recommended) or `pip install scfw`; version 2.2.0 or newer
  - https://github.com/DataDog/supply-chain-firewall
  - Looked up on `PATH`, but never in the project or in `node_modules/.bin`
  - If scfw is not available, use `--allow-npm-install` to fall back to npm: packages are then not checked for known malware

---

## Security Model

### scfw (Supply Chain Firewall)

When available, dep-guard always prefers scfw to:
- Block known vulnerable packages
- Detect suspicious behavior
- Enforce security policies during install

### NPQ (Node Package Query)

NPQ checks run before every install:
- Supply-chain risk signals
- Package health & maintenance status
- Provenance verification

Issues found by NPQ are matched against the allowlist. Unrecognized issues require explicit user approval.

scfw works on a copy of the project, without workspaces, `npm-shrinkwrap.json`, `.npmrc` and local files. When that means it can't see what would be installed, dep-guard says so and asks, with No as the default. `dep-guard scfw`, which asks nothing, fails then unless you add `--allow-unchecked`; its JSON names the reason in `unchecked`.

### The Project's Own Settings

A project's `.npmrc` can name another registry, a proxy or a program to run, and the checks would then be about something else. dep-guard lists every setting it doesn't know to be harmless before it starts npm, and asks. Commands that ask nothing (`npq`, `scfw`, `update --dry-run`) fail unless you add `--allow-unchecked`. Your own `~/.npmrc` is not questioned.

### What It Doesn't Protect From

- `dep-guard quality` runs the project's own scripts. Use it only on a project you trust; `update` asks before each of them
- `--ignore-scripts` keeps packages from running code while they are installed, not when you build, test or start the project
- `npm ci` at the end of `update` and `add` installs the lockfile as it is. Run `install` first on a project you don't know: it checks the whole lockfile
- Packages bundled inside another package are not looked at
- A dependency can ask for a package under another name. While it isn't in the lockfile, scfw looks for the made-up name
- A package from a URL or git that only a dependency asks for, and nobody was asked about, is refused by npm (`EALLOWREMOTE`, `EALLOWGIT`)
- `dep-guard-allowlist.json` belongs to the project, so look through it in a project you don't know
- `npm audit` reports moderate advisories for dep-guard itself, in `glob` and `minimatch`. They come with npq through npm's own libraries, which don't allow the fixed versions yet, and are about slow or wrong matching of file names
- Run dep-guard from a global install: with `npx` the project or its packages can influence what runs

### Why a Safety Buffer?

Waiting N days (default: 7) protects against:
- Typosquatting attacks
- Compromised maintainer accounts
- Rushed or broken releases
- Early-stage supply-chain attacks

---

## Usage

```bash
dep-guard <command> [options]
```

### Commands
- `install` – Fresh install from package.json
- `update` – Safe dependency updates
- `add <package>` – Securely add a dependency
- `npq <package[@version]>` – Run NPQ security check on a single package
- `scfw <package@version...>` – Install packages via scfw
- `quality` – Run quality checks standalone

### Options

Values can follow a space or an equals sign (`--days 14`, `--days=14`). Unknown options are refused.

| Flag | Default | Applies to | Description |
|---|---|---|---|
| `-d, --days <n>` | `7` | all | Safety buffer in days. Versions published more recently than this are excluded. Increase for stricter safety, decrease if you need faster access to new releases. |
| `--allow-npm-install` | off | `install`, `update`, `add`, `scfw` | Fall back to plain `npm install` when `scfw` is not available. Not recommended for production workflows — scfw is the preferred install path. |
| `--allow-unchecked` | off | `npq`, `scfw`, `update --dry-run` | Go on when something can't be checked: settings in the project's `.npmrc`, or a project scfw can't see. Without it these commands fail, because they don't ask. |
| `--dry-run` | off | `update` | Show available updates and their version bumps without installing anything. Combine with `--json` for structured output suitable for automation or AI agents. |
| `--json` | off | `npq`, `scfw`, `quality`, `update --dry-run` | Output structured JSON instead of interactive output. Intended for automation, CI pipelines, and AI agent integrations. See each command section for the exact schema. Only the JSON goes to stdout, everything else to stderr; a run that cannot start answers `{ "error": "…" }`. |
| `-D, --save-dev` | off | `add` | Install the package as a dev dependency (`devDependencies`). |
| `--lint <script>` | `lint` | `update`, `quality` | Name of the npm script to use for linting. If the script is not present in `package.json`, the lint check is skipped gracefully. |
| `--typecheck <script>` | `typecheck` | `update`, `quality` | Name of the npm script to use for type checking. Skipped if the script is missing. |
| `--test <script>` | `test` | `update`, `quality` | Name of the npm script to use for running tests. Skipped if the script is missing. |
| `--build <script>` | `build` | `update`, `quality` | Name of the npm script to use for building. Skipped if the script is missing. |
| `-v, --version` | — | all | Print the installed dep-guard version and exit. |
| `-h, --help` | — | all | Print the help message and exit. |

---

## Install / Run

```bash
npm install -g @roland.botka/dep-guard

dep-guard install
dep-guard update
dep-guard add vue
```

Or without installing:

```bash
npx @roland.botka/dep-guard update --dry-run
```

---

## Development

```bash
npm run typecheck
npm test
npm run test:coverage
```

---

## Notes

- Quality checks are optional and skipped if scripts are missing
- All installs intentionally use `--ignore-scripts` by default

---

## License

MIT (see `LICENSE`)
