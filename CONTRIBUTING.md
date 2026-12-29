# Contributing to YourSearch

## Prerequisites

- **Node.js 22.18 or later.** CI runs Node 22 and Node 24 on Linux, macOS, and Windows.
- **pnpm**, at the exact version in the `packageManager` field of `package.json`.
  - With Corepack (bundled with Node.js 22 and 24): `corepack enable`, then use `pnpm` normally. Or run `corepack pnpm <command>` without enabling it.
  - Without Corepack (Node.js 25 and later no longer bundle it): install the pinned version with `npm install --global pnpm@<version>`.
- **A file system that supports symbolic links** (NTFS, ReFS, APFS, ext4, ...). pnpm links workspace packages with symlinks, which **exFAT and FAT32 drives do not support**: installation fails there even with `node-linker=hoisted`. Clone the repository onto a supported drive.

## Everyday commands

| Command                             | What it does                                                                 |
| ----------------------------------- | ---------------------------------------------------------------------------- |
| `pnpm install`                      | Install dependencies (CI uses `--frozen-lockfile`)                           |
| `pnpm build`                        | Compile every package (`tsc -b`), then bundle the browser runtime and `ui`   |
| `pnpm test`                         | Run all Vitest suites                                                        |
| `pnpm test:e2e`                     | Build, then run the Playwright suites in Chromium, Firefox, and WebKit       |
| `pnpm example:basic`                | Build `examples/basic` and serve it at http://127.0.0.1:8080/                |
| `pnpm example:documentation`        | Build `examples/documentation` and serve it at http://127.0.0.1:8080/        |
| `pnpm bundle-size`                  | Build, then check the runtime bundles against the M3 budgets                 |
| `pnpm lint`                         | ESLint with type-aware rules                                                 |
| `pnpm format` / `pnpm format:check` | Prettier                                                                     |
| `pnpm typecheck`                    | Build, then type-check every package, script, and fixture                    |
| `pnpm check-deps`                   | Enforce the dependency boundaries in `docs/ARCHITECTURE.md` section 3.1      |
| `pnpm check-licenses`               | Check the production dependency licences against the TD-31 allowlist         |
| `pnpm build:publish`                | Map-free build of the seven packages from empty `dist` folders (publishing)  |
| `pnpm check-packages`               | Pack the seven packages, check their contents, install each outside the repo |
| `pnpm changeset`                    | Describe a user-facing change for the changelog (see below)                  |
| `pnpm run verify`                   | Everything CI checks, in order                                               |
| `pnpm determinism`                  | Write a determinism report (artifact hashes for the fixture corpora)         |
| `pnpm bench:core`                   | Core algorithm benchmarks; results go to `benchmarks/results/`               |
| `pnpm bench:browser`                | Browser performance harness (not in CI; numbers of the machine it runs on)   |

Use `pnpm run verify`, not `pnpm verify` or `pnpm ci`: `pnpm ci` is pnpm's own clean-install command.

**Packages and versions.** The seven packages are versioned in lockstep. `pnpm build` regenerates the version modules (`scripts/generate-versions.ts`) from the manifests, and tests fail if a committed module or a version is out of step. Before checking what would be published, run `pnpm build:publish` then `pnpm check-packages` (it needs registry access to install the tarballs; `--contents-only` skips that), and run `pnpm build` afterwards to restore the development source maps. After a configuration schema change, `pnpm config-schema` rewrites both committed copies of the JSON Schema (`packages/config/schema` and `packages/cli/schema`).

`pnpm test:e2e` runs these Playwright suites in order: `packages/runtime-browser`, `examples/basic`, `packages/ui` (React 19 and the React 18.3 lane), and `examples/documentation` twice, at `/` and at the base path of GitHub Pages. It is not part of `verify`; CI runs it on Linux (`validate / browsers`). It needs Playwright's browser builds, installed once per Playwright version with `pnpm exec playwright install chromium firefox webkit` (they download outside `node_modules` and are not covered by `minimumReleaseAge`).

**User guide.** `docs/guide/` is written for users of the packages, and changes together with the behaviour it describes. The commands and files of `getting-started.md` are run as they are by `scripts/consumer-journey.ts` (in the full CI tier): a fenced block with a file name after its language is a file, and a `sh` block is a list of commands. `scripts/test/guide.test.ts` checks the configuration examples and that the references are complete, and the page build of `examples/documentation` checks every link. A new page also goes into `GUIDE` in `examples/documentation/scripts/prepare-content.ts`.

**Documentation site.** `examples/documentation` is the site, and `.github/workflows/pages.yml` deploys it to GitHub Pages. The maintainer starts that workflow by hand, from `main`.

**Changesets.** When a change affects users of a published package, add a changeset with `pnpm changeset`: select the affected packages, choose `patch` or `minor`, and write the note for the changelog. All seven packages always get the same version. Changes to tests, CI, examples, or internal documentation need none. Changesets only edits versions and changelogs here; it never publishes and never creates tags. Releases are made by the maintainer ([RELEASING.md](RELEASING.md)).

## Rules that CI enforces

- **Core stays portable (invariant I1).** `packages/core/src` must not import Node.js built-ins or UI frameworks, or use `window`, `document`, `fetch`, or `process`. ESLint and `scripts/check-deps.ts` both check this.
- **Determinism.** Artifact hashes for the fixture corpora are committed as Vitest snapshots (`packages/core/test/__snapshots__`). Every OS and Node version in CI must reproduce them byte for byte. A change that intentionally alters artifacts must update the snapshot and explain why in the pull request.
- **Golden relevance suite.** `fixtures/corpus-dev/golden.ts` pins down expected ranking. A change that breaks an expectation needs either a fix or a reviewed update to the expectation, with a rationale (see `fixtures/corpus-dev/README.md`).
- **Browser runtime.** The Playwright suites pass in Chromium, Firefox, and WebKit on Linux, and the runtime bundles stay within the M3 budgets (`pnpm bundle-size`, gzip level 9). The size gate runs only in the Linux Node 24 job, which is authoritative. Budgets are never raised to absorb an overrun.
- **No new runtime dependencies** without an entry in `docs/TECHNICAL_DECISIONS.md` (dependency admission policy).
- **Licences and packages.** Production dependencies stay within the licence allowlist (`pnpm check-licenses`), and the seven tarballs hold exactly the intended files (`validate / packages`, which runs `pnpm check-packages --contents-only`).
- **Workflows.** Every action is pinned to a full commit SHA with its version in a comment, and only the publish job of `release.yml` and the deploy job of `pages.yml` may request an identity token (`scripts/test/workflows.test.ts`).
- **Milestone scope.** Work follows `docs/IMPLEMENTATION_ROADMAP.md`. Don't add packages, options, or placeholder APIs for features scheduled in later milestones.

## Updating dependencies

`pnpm-workspace.yaml` sets `minimumReleaseAge` to 7 days, so newly published versions are not installed straight away. Pin exact versions for tools. TypeScript is held at 6.0.x until `typescript-eslint` supports TypeScript 7 (see `docs/TECHNICAL_DECISIONS.md`, TD-01).
