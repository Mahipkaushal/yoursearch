# M5 Step S2 Plan: Publishable Package Preparation

> Status: **approved and implemented in M5 S2** (maintainer approval of decisions S2-D1 to S2-D15 on 2026-12-25; section 13 records the implementation and its deviations). The plan text below is kept as reviewed. Audited state for the plan: branch `milestone/m5-release` at `3173229` (S1 follow-up, CI run 51746570191 green).

Evidence tags as in the planning review: **[Verified]** was checked on `3173229` during this audit; **[Assumption]** still needs verification, and the step that verifies it is named.

## 1. Summary

S2 makes the seven packages publishable without publishing them. It changes manifests, READMEs, version handling, and the packed contents, and it adds checks that pack, inspect, install, and import the seven tarballs. It does not add Changesets, a release workflow, npm credentials, or an npm organization; those stay in S3 or with the maintainer.

The S2 audit re-verified every B finding of the planning review on the current head and found these additional issues (section 4, item 12):

- **Licence notice missing in published bundles.** `@yoursearch/runtime-browser` publishes `dist/worker.js` and `dist/standalone/*.js`, which inline minified MiniSearch code (MIT, "Copyright 2022 Luca Ongaro") with no licence notice. MIT requires the notice in copies or substantial portions. The worker budget has 408 gzip bytes of headroom, so a full licence text in the bundle would exceed the M3 budget; a one-line notice plus a notices file fits.
- **The recorded engine version can be wrong for consumers.** `core` records `ENGINE_VERSION = '7.2.0'` (a constant) in every manifest, but depends on `minisearch ~7.2.0`, so a consumer can resolve 7.2.x with x > 0 while the manifest still says 7.2.0.
- **No clean step before packing.** `tsc -b` never deletes the outputs of removed sources, so a stale module could be packed. None exists today (checked for all seven packages).
- **A fourth hardcoded version.** `packages/runtime-browser/test/built-artifacts.test.ts:148` hardcodes `@yoursearch/runtime-browser@0.0.0`, in addition to the places B-8 names.
- **`CHANGELOG.md` would not be packed.** The `files` lists do not name it, and npm does not include changelogs automatically. Changesets (S3) writes one per package.
- **README rewrites reach the documentation site.** `examples/documentation` copies the package READMEs and resolves only relative links to internal routes. Absolute GitHub links would become external links on the site.
- **`pnpm publish` has no trusted publishing** (**[Assumption]**, third-party sources). Packing with pnpm and publishing the same tarballs with the npm CLI keeps pnpm's conversions and the root `LICENSE`, and publishes exactly the bytes that were tested.

The concurrency investigation (section 5) found that the build never parses two documents at the same time, so S1's per-document memory peak does not multiply today. It also records two pre-existing gaps that S2 does not fix: no cumulative work or content budget for a build, and all drafts held in memory until the budgets are checked at the end.

## 2. Scope Boundary

| In S2 | Not in S2 |
| --- | --- |
| Manifest metadata, `private` removed, `publishConfig`, `files` rules | Changesets installation and configuration (S3, D-5, D-12) |
| Map-free publish build (D-4 option (b), TD-31 open item 7) | `release.yml`, any workflow change, CI wiring of the new checks (S3, S4) |
| Version constants generated from `package.json`, tests read versions | Any version bump; versions stay `0.0.0` |
| Packed-content check (B-14) and a Node-level install and import smoke of all seven tarballs | The browser consumer journey: Vite, React 18.3 lane, no-bundler page, pnpm consumer (S4) |
| Licence check script against the TD-31 allowlist (proposed, decision S2-D8) | `pnpm audit` (S3), Dependabot or Renovate (deferred) |
| README rewrites with absolute links | `docs/guide/` and GitHub Pages (S5) |
| Config schema shipped in the CLI package (B-17, chosen direction) | npm organization, namespace verification, credentials, publishing (maintainer) |
| MiniSearch notice in bundles (decision S2-D10) | A cumulative build-work budget or streaming collection (section 5, recorded only) |

## 3. Current State **[Verified]**

`pnpm build`, then `pnpm pack --pack-destination <scratch>` in each package, then `tar -tzf` and the packed `package.json`:

| Package | Files | `.tsbuildinfo` | `.map` files | Size report | `LICENSE` | Packed dependencies |
| --- | --- | --- | --- | --- | --- | --- |
| `yoursearch` | 36 | yes | 16 | - | root copy | the four `@yoursearch/*` at `0.0.0` |
| `@yoursearch/core` | 92 | yes | 44 | - | root copy | `minisearch ~7.2.0` |
| `@yoursearch/config` | 33 | yes | 14 | - | root copy | core `0.0.0`, `zod 4.6.7` |
| `@yoursearch/adapters` | 68 | yes | 32 | - | root copy | core `0.0.0`, 10 exact third-party pins (S1 added `acorn`, `acorn-jsx`) |
| `@yoursearch/indexing` | 92 | yes | 44 | - | root copy | config and core `0.0.0`, `zod 4.6.7` |
| `@yoursearch/runtime-browser` | 90 | yes | 40 | yes | root copy | core `0.0.0` |
| `@yoursearch/ui` | 75 | yes | 34 | yes | root copy | core `0.0.0`; peers runtime-browser `^0.0.0`, `react ^18.3 \|\| ^19` (optional) |

Unchanged since the planning review apart from `adapters` (S1 added two internal modules: 60 to 68 files). Also verified:

- All seven manifests have `"private": true`, version `0.0.0`, `license: MIT`, a description, and no `repository`, `homepage`, `bugs`, `keywords`, `author`, or `publishConfig`.
- Every `exports` and `bin` target exists in its tarball; `dist/bin.js` starts with `#!/usr/bin/env node`.
- `workspace:*` becomes the exact version, `workspace:^` becomes `^<version>`, and `catalog:` becomes `4.6.7` (B-9).
- Every `.js.map` and `.d.ts.map` references `../src/*.ts`, which is not packed (B-6).
- The `LICENSE` in every tarball is byte-identical to the root `LICENSE`; pnpm adds it because no package has its own (B-11).
- No stale build output: every `dist/*.js` (outside `dist/standalone/`) corresponds to a source module, in all seven packages.
- The `ui/controller` declarations do not reference React; the six `ui/react` declaration files do.

## 4. Plan by Topic

### 4.1 Package privacy and publication readiness (item 1)

- Remove `"private": true` from the seven package manifests. The root `yoursearch-monorepo`, the examples, `benchmarks`, and `packages/ui/e2e/react-18` stay private.
- Add `"publishConfig": { "access": "public" }` to the six scoped packages (B-3). Without it, the first publish of a scoped package fails as restricted.
- `scripts/check-deps.ts` treats only private packages under `examples/` as applications (line 87), so removing `private` from `packages/*` changes none of its rules **[Verified]**.
- Risk: once `private` is gone, `pnpm publish` from a developer machine is no longer refused by the manifest. No npm credentials exist on the development machine or in CI (TD-31: none are created), so a publish cannot succeed. The alternative, keeping `private` until the release step, makes the S2 checks less representative (decision S2-D1).

### 4.2 Package names (item 2)

- The names `yoursearch` and `@yoursearch/*` stay (TD-31, D-2). No manifest name changes; `check-deps`, `init`, the runtime handshake, and the CSS prefixes are unaffected.
- Not done in S2, by constraint: no npm organization, no reservation, no fallback scope. TD-31 open item 1 (namespace ownership) stays open and blocks any publish, not S2 itself. The squatting window for the unscoped `yoursearch` (review N-3) remains until a first publish.

### 4.3 Repository and package metadata (item 3)

Per package (directory shown for the CLI, whose name differs from its folder):

```json
{
  "repository": {
    "type": "git",
    "url": "git+https://github.com/Mahipkaushal/yoursearch.git",
    "directory": "packages/cli"
  },
  "homepage": "https://github.com/Mahipkaushal/yoursearch/tree/main/packages/cli#readme",
  "bugs": { "url": "https://github.com/Mahipkaushal/yoursearch/issues" },
  "keywords": ["search", "static-search", "full-text-search", "markdown", "mdx"]
}
```

- `repository.url` must match the GitHub repository the publish workflow runs in, or npm rejects the provenance (B-2). **[Assumption]** about npm's exact normalization of `git+https://...git`; verified by the S3 dry run.
- `homepage`: the package folder on GitHub until the documentation site is live, then the Pages URL (S5). Decision S2-D3.
- `keywords`: proposed per package (core: search, full-text-search, bm25, minisearch; runtime-browser: web-worker, static-site; ui: react, search-ui, combobox; adapters: markdown, mdx, unified; cli: cli, static-search). Final list at implementation; maintainer may trim.
- `author`: not set today. The maintainer decides whether to add one and in which form (S2-D4); S2 does not invent it.
- `funding`: none (review C-13, deferred).
- Engines unchanged: `>=22.18` on the four build-time packages, none on `core`, `runtime-browser`, `ui` (TD-01, B-12).

### 4.4 Tarball contents (item 4)

| Content | Plan | Mechanism |
| --- | --- | --- |
| `dist/.tsbuildinfo` (all seven) | exclude | `"!dist/.tsbuildinfo"` in `files`. The file stays inside `dist`, so deleting `dist` still forces a full rebuild; moving it out of `dist` would let `tsc -b` skip a rebuild after `dist` is deleted. |
| `dist/bundle-size-report.json` (runtime-browser, ui) | exclude | `"!dist/bundle-size-report.json"`; the CI artifact upload path in `ci-matrix.yml` stays as it is (no workflow change) |
| `.js.map`, `.d.ts.map` | not emitted in the publish build, and excluded | section 4.5; `"!dist/**/*.map"` as a second guard |
| `LICENSE` | keep (root copy) | asserted by the packed-content check (B-11) |
| `CHANGELOG.md` | include when it exists | add `"CHANGELOG.md"` to `files` now (no effect until S3 creates it) |
| CLI declarations (`dist/*.d.ts`) | optional exclusion | the CLI exports only `./package.json`, so its 8 declaration files serve no consumer (decision S2-D12) |
| `dist/standalone/*`, `dist/worker.js` | keep | the no-bundler path (J-5); documented in S5 |
| `packages/cli/schema/` | add | B-17, section 4.11 |
| `packages/runtime-browser/THIRD_PARTY_NOTICES.md` | add | MiniSearch notice, section 4.12 (S2-D10) |

**[Verified]** on a scratch copy of `core` (no repository file changed): `files: ["dist", "!dist/.tsbuildinfo", "!dist/**/*.map", "README.md"]` packs 46 files with no map and no `.tsbuildinfo`, with both `npm pack` and `pnpm pack` (pnpm 11.29.0).

Stale outputs: the publish build starts from `tsc -b --clean`, and the packed-content check asserts that every packed `dist/**/*.js` outside the bundled outputs corresponds to a source module.

### 4.5 Declaration files and source maps (item 5)

- Declarations (`.d.ts`) stay in every package (TD-01).
- D-4 option (b): no map that points to unshipped sources is published. TD-31 open item 7 asks for the mechanism. Options:

| Option | Effect | Assessment |
| --- | --- | --- |
| **A. Map-free publish build** | `tsc -b tsconfig.build.json --clean`, then `tsc -b tsconfig.build.json --sourceMap false --declarationMap false`, then the esbuild steps | **Recommended.** **[Verified]** with TypeScript 6.0.3: the build emits no `.map` file and no `sourceMappingURL` comment, and a following normal `pnpm build` restores all 224 maps. The development build keeps its maps. |
| B. No maps anywhere | `sourceMap` and `declarationMap` off in `tsconfig.base.json` | Simpler, but inside the workspace cross-package imports resolve to `dist/*.d.ts` through the export maps, so declaration maps are what take "go to definition" to `src`. B loses that. |
| C. Exclude maps through `files` only | maps omitted, `//# sourceMappingURL=` comments stay | Leaves dangling references; bundlers may warn about missing maps (**[Assumption]**). Rejected. |

- Proposed root script: `build:publish` runs option A followed by the runtime and UI esbuild steps (which emit no maps today: the standalone files and `worker.js` have none **[Verified]**). The packed-content check asserts that no `.map` file and no `sourceMappingURL` comment is packed.
- After a publish build, `pnpm build` must be run again to restore development maps; the check script does that at the end.

### 4.6 README links and content (item 6)

- Seven READMEs carry "Not published yet" banners, milestone status lines, and contributor content; six have relative links `../../docs/...` that do not resolve on npmjs.com or in `node_modules` (B-7) **[Verified]** (`adapters`, `config`, `core`, `indexing`, `runtime-browser`, `ui`; `cli` has a banner and no links).
- S2 rewrites each README for a consumer: what the package is, who installs it directly, install command, a minimal example, Node or browser requirements, and links. Contributor material (milestones, review reports) moves out or is linked from the root README.
- Links become absolute: `https://github.com/Mahipkaushal/yoursearch/blob/main/<path>`. A README is frozen into each published version, so links to `main` can drift later; tag links (`blob/v0.1.0/`) are stable but cannot be checked before the tag exists. Recommended: `main` now, a link check in the S2 validation (every absolute repository link resolves to a file at HEAD), and the links switched to `docs/guide/` or the Pages site in S5 (decision S2-D5).
- Side effect on `examples/documentation` (**[Verified]** in `scripts/build-pages.ts`, `resolveLink`): relative links to prepared files become internal routes, absolute URLs become external links. After the rewrite, the package pages of the documentation site would link to GitHub instead of to their own routes. Options: (a) map `https://github.com/Mahipkaushal/yoursearch/blob/main/<prepared path>` to the internal route in `resolveLink` (small change plus a unit test), or (b) accept external links. Recommended (a), because S2 causes the change. The DOC suite (`site.spec.ts` checks the ui README's `#styles` anchor, unaffected) and `prepare-content.test.ts` must stay green.

### 4.7 Versioning and Changesets (item 7)

S2 prepares what Changesets needs and leaves Changesets itself to S3 (D-5; its admission check under D-12 belongs to S3).

- **Version constants (B-8).** Today `adapters/src/version.ts` and `indexing/src/version.ts` are hand-kept `'0.0.0'`, `runtime-version.ts` is generated, and `changeset version` edits only `package.json`. Proposed: extend `scripts/generate-runtime-version.ts` into `scripts/generate-versions.ts`, which writes all three files from the manifests, is run by `pnpm build`, keeps the committed files (so a fresh checkout typechecks without a build), and rewrites a file only when its content changes. S3 then runs it after `changeset version`. Alternative: read `package.json` at run time; rejected because `rootDir: src` excludes the manifest from compilation and the constant enters `buildId` (decision S2-D7).
- **Tests read versions from the manifests:** `packages/cli/test/cli.test.ts` lines 53 and 70; `packages/runtime-browser/test/built-artifacts.test.ts` line 148 (new). `packages/indexing/test/version.test.ts` additionally asserts that all seven package versions are equal (lockstep, TD-19).
- **Effect of a version bump:** `buildId` includes the indexing `VERSION` (`identity.ts:80`), so every build ID changes at the bump. No committed golden file or snapshot contains the version **[Verified]**; the determinism comparison runs within one CI attempt and is unaffected. The `0.0.0-test` style versions in test helpers are test inputs and stay.
- **For S3, recorded only:** `.changeset/config.json` with `fixed: [[the seven names]]`, `access: "public"`, `baseBranch: "main"`, the default changelog, and `privatePackages: { version: false, tag: false }`; one `v0.1.0` tag (TD-31 open item 3).

### 4.8 React peers and exact-pinned consumer-test dependencies (item 8)

- `ui` peers stay: `react ^18.3 || ^19`, optional; no `react-dom` peer (M4-D3). `ui/src` imports no `react-dom` (one comment mentions it) **[Verified]**.
- `@yoursearch/runtime-browser` stays a required peer (`workspace:^`, packed as `^0.1.0` at release, >=0.1.0 <0.2.0).
- `@yoursearch/core` stays a dependency of `ui` although `ui`'s JavaScript never imports it (check-deps rule 9): the `ui` declarations import its types (7 references, plus 2 to runtime-browser) **[Verified]**, so TypeScript consumers need it installed.
- TypeScript users of `ui/react` need `@types/react` themselves (normal for React projects); `ui/controller` declarations need no React types **[Verified]**. The installation guide (S5) says so.
- The packed `ui` manifest keeps its `devDependencies`; package managers ignore them for consumers. No change.
- Exact pins for consumer tests (D-12): the S2 install smoke uses `react@19.3.1` and `react-dom@19.3.1`, the versions already in the repository lockfile. React 18.3.1 and `vite` 8.4.0 (also already used in the repository) join in S4.

### 4.9 npm provenance and trusted publishing prerequisites (item 9)

S2 delivers the manifest side; the rest is S3 or maintainer work.

| Prerequisite | Where |
| --- | --- |
| `repository.url` equal to the publishing repository | S2 (section 4.3) |
| `publishConfig.access: "public"` for scoped packages | S2 |
| npm CLI 11.5.1 or newer and Node 22.14.0 or newer in the publish job (**[Assumption]**, third-party sources) | S3 |
| `id-token: write` only in the publish job, protected GitHub environment with the maintainer as reviewer, SHA-pinned actions | S3 (review C-6), maintainer creates the environment |
| Trusted publisher configured per package on npmjs.com | maintainer, after namespace verification |

**First publication (TD-31 open item 2).** Third-party sources agree that a trusted publisher can be configured only for a package that already exists on the registry, so the first version of each of the seven packages cannot be published by OIDC alone (**[Assumption]**, not yet checked against npm's own documentation; one source also describes a newer `npm stage publish` flow that can create a package). If confirmed, D-6 ("trusted publishing from the first release, if technically supported") falls back to a path that needs the separate authorization TD-31 requires: for example a manual first publish by the maintainer with 2FA (no provenance), or a short-lived token in the protected environment. S3 verifies this before any decision.

**Publishing tool.** Sources indicate that `pnpm publish` does not perform OIDC trusted publishing. Recommended for S3: `pnpm pack` (keeps the workspace and catalog conversions and the root `LICENSE`), the S2 checks on those tarballs, then `npm publish <tarball>`, so the published bytes are the tested bytes.

### 4.10 Independent installation and consumer validation (item 10)

New script `scripts/check-packages.ts` (name to confirm), run locally in S2 and wired into CI in S4 (D-7):

**Part 1, packed contents (B-14 plus S2 additions), for each tarball:**
- `package.json`, `README.md`, and `LICENSE` (identical to the root) present.
- No `.tsbuildinfo`, `bundle-size-report.json`, `.map` file, or `sourceMappingURL` comment; no `src/`, `test/`, or `e2e/` path.
- Every `exports` and `bin` target present; every packed `dist/**/*.js` outside the bundled outputs corresponds to a source module.
- Packed manifest: no `private`; `publishConfig.access: "public"` for scoped names; `repository.directory` equal to the package folder; no `workspace:` or `catalog:` left; internal dependencies equal to the lockstep version; peers as in section 4.8.
- The CLI contains `schema/yoursearch.config.schema.json`, byte-identical to `@yoursearch/config`'s.
- `runtime-browser` bundles begin with the MiniSearch notice, and `THIRD_PARTY_NOTICES.md` is packed (if S2-D10 is approved).

**Part 2, independent installation.** For each package, a fresh temporary project outside the repository installs only that tarball plus the tarballs of its internal dependency closure, then imports every exported subpath:

| Package | Installed tarballs | Checks |
| --- | --- | --- |
| core | core | import `.` and `./errors` |
| config | config, core | import `.`; resolve `./schema.json` |
| adapters | adapters, core | import `.`, `./markdown`, `./mdx`, `./json` |
| indexing | indexing, config, core | import `.` |
| runtime-browser | runtime-browser, core | import `.`; resolve `./worker` |
| ui | ui, runtime-browser, core, `react@19.3.1`, `react-dom@19.3.1` | import `./controller`, `./react`; resolve both CSS files |
| yoursearch | all seven tarballs | `npx yoursearch --version` equals the manifest version; `init` and `build --strict` on a small Markdown, MDX, and JSON fixture; the generated `$schema` path resolves |

Plus one TypeScript check: a small consumer file importing every typed export, compiled with the repository's TypeScript 6.0.3 against the installed packages under `moduleResolution: nodenext` and `bundler`.

Install policy: `npm install --ignore-scripts --before=<now minus 7 days>`, so transitive third-party dependencies resolved at test time follow the repository's 7-day release-age rule (TD-02) and run no install script. Needs registry access; the browser, Vite, React 18.3, no-bundler, and pnpm lanes stay in S4.

### 4.11 Config schema in the CLI package (B-17, chosen direction)

- `scripts/generate-config-schema.ts` writes the schema to both `packages/config/schema/yoursearch.config.schema.json` and `packages/cli/schema/yoursearch.config.schema.json`. The existing drift test is extended to the second file, so the copies cannot differ.
- CLI manifest: `files` adds `schema`; `exports` adds `"./schema.json": "./schema/yoursearch.config.schema.json"` (mirrors `config`).
- `init` (`packages/cli/src/commands/init.ts:105`) writes `"$schema": "./node_modules/yoursearch/schema/yoursearch.config.schema.json"`. A consumer installs `yoursearch` directly, so the path exists under npm and under pnpm's isolated layout. CLI tests and snapshots that contain the old path are updated.
- `examples/basic/yoursearch.config.json` keeps its repository-relative `$schema`. ARCHITECTURE and CONTENT_MODEL mentions of the path are updated.

### 4.12 Dependency and licence validation (item 11)

- **Licence check.** New `scripts/check-licenses.ts`, root script `check-licenses`: runs `pnpm licenses list --prod --json` for the seven packages and fails on any licence outside MIT, ISC, BSD-2-Clause, BSD-3-Clause, and Apache-2.0, on a missing or unknown licence, and on a compound expression containing a licence outside the list, unless it is listed as a reviewed exception in TECHNICAL_DECISIONS. Today **[Verified]**: 119 production packages, MIT 116, ISC 2 (`github-slugger`, `yaml`), BSD-2-Clause 1 (`entities`); no exception needed. Development-only licences (TD-29: axe-core MPL-2.0, elkjs) stay out of scope because nothing from them is published. The review placed this check in S3 (C-4); S2 is proposed because it validates the packages and needs no workflow change; the CI wiring stays in S3 (decision S2-D8).
- **Bundled third-party code (new).** The runtime bundles inline MiniSearch without its notice (section 1). Proposed: an esbuild `banner` in `scripts/build-runtime-browser.ts` on the bundles that contain MiniSearch (`worker.js`, `standalone/worker.js`, the standalone fallback chunk), for example `/*! MiniSearch 7.2.0 | (c) 2022 Luca Ongaro | MIT | see THIRD_PARTY_NOTICES.md */`, plus `packages/runtime-browser/THIRD_PARTY_NOTICES.md` with the full licence text. Budget effect: about 100 raw and 90 gzip bytes per bundle against 408 (worker) and 766 (fallback) gzip bytes of headroom; the budgets themselves do not change. The packed check asserts the banner and the file. Not legal advice (decision S2-D10).
- **Dependency rules.** `check-deps` stays as it is and runs in `verify`. Production dependencies per package match the dependency-count targets at the top of TECHNICAL_DECISIONS, except `adapters`: 12 direct, against "about 10", including `acorn` and `acorn-jsx` from S1 (approved).
- **MiniSearch range (new).** `core` depends on `minisearch ~7.2.0` (TD-04, patch-only by design) but records the constant `ENGINE_VERSION = '7.2.0'`. Options: (a) pin `7.2.0` exactly in `core` for v0.1.0 (changes a dependency specifier and the lockfile importer entry; TD-04 amended); (b) keep `~7.2.0` and document that the recorded engine version is the version tested, not necessarily the one installed; (c) read the installed version at build time. Recommended (a) for truthful manifests (decision S2-D11). S2 changes nothing here without approval.

### 4.13 Additional issues found (item 12)

| # | Finding | Class | Proposal |
| --- | --- | --- | --- |
| A-1 | Runtime bundles inline MiniSearch without its MIT notice | Required | Section 4.12, S2-D10 |
| A-2 | `ENGINE_VERSION` is a constant while the dependency is `~7.2.0` | Required (decision) | Section 4.12, S2-D11 |
| A-3 | No clean step before packing; stale outputs could be packed | Required | Publish build starts from `tsc -b --clean`; check asserts source correspondence |
| A-4 | `built-artifacts.test.ts:148` hardcodes the runtime version | Required | Section 4.7 |
| A-5 | `CHANGELOG.md` not in `files` | Required (for S3) | Section 4.4 |
| A-6 | README rewrite turns documentation-site links external | Required (decision) | Section 4.6, S2-D5 |
| A-7 | The CLI tarball ships declarations nobody can import | Optional | S2-D12 |
| A-8 | `pnpm publish` lacks OIDC trusted publishing (**[Assumption]**) | Informational for S3 | Pack with pnpm, publish tarballs with npm |
| A-9 | Install-time resolution in consumer tests ignores the 7-day rule | Required | `--before` and `--ignore-scripts` (section 4.10) |
| A-10 | Actions in `ci.yml`/`ci-matrix.yml` are pinned by tag (`@v4`), not SHA | Deferred to S3 (C-11) | Unchanged in S2 |
| A-11 | `runtime-browser`'s `./worker` export has no types | None (asset) | Documented in S5 |
| A-12 | Build memory and cumulative work (section 5) | Recorded | Not S2 |

## 5. Concurrency, Memory, and Cumulative Work (Investigation Only)

**How documents are processed** **[Verified]**:
- `collectDocuments` (`packages/indexing/src/pipeline/collect.ts:61`) runs all sources with `Promise.all`; results are combined in config order, so output does not depend on timing.
- Within a source, files are read one after another (`readSourceFiles` awaits `stat` and `readFile` per path) and parsed synchronously (`parser.parse` in `markdown-adapter.ts`; `markdownToText` per JSON record).
- No `worker_threads` or child processes are used anywhere in `indexing`, `adapters`, `cli`, or `core`.
- So sources interleave only at file reads, and **at most one document is being parsed at any moment**. A parse runs to completion before another source resumes.

**Implications of S1's per-document peak (about 600 MiB at the limits):**
- The peak is transient: the syntax tree is local to one file and becomes garbage after extraction. Today it does not multiply with the number of sources or documents.
- Concurrent sources still hold their own read buffers and JSON values at the same time: up to 2 MiB per Markdown file and 20 MiB per JSON file (plus `JSON.parse` objects) per source in flight.
- A machine or container whose Node heap limit is below about 1 GiB can run out of memory on a single document that the limits accept. The build fails without publishing (publication is atomic), but the failure is a crash, not a diagnostic. The user guide (S5) should state a minimum memory, and SECURITY section 2.4 could record it.
- Any future parallel parsing (worker threads) would multiply the peak by the degree of parallelism and must be sized against the heap; determinism is already preserved by the ordered combination.

**No cumulative build-work budget:**
- The S1 limits bound each document. A build may contain up to `limits.documentsTotal` (100,000 by default) documents, each up to the per-document bound (about 2 to 3 s at the limits), so worst-case build time is unbounded in practice (on the order of days).
- All drafts are held in memory until the lifecycle and index build finish, and the artifact budgets (`maxIndexRawBytes` 25 MiB, `maxIndexTransferBytes` 5 MiB) are checked only after the index is built. A very large corpus can therefore exhaust memory before any budget reports an error. This is pre-existing and not caused by S1.
- Both are deterministic and affect build time only; nothing executes, and nothing is published by a failed build. For untrusted content in CI (SECURITY section 2.9), the practical bound today is the CI job timeout.
- Options for a later step (not S2, no implementation proposed here): a deterministic build-wide total of the S1 estimates (for example a `limits.parseWorkTotal`), a build-wide content-size limit checked during collection, streaming collection, and a documented `timeout-minutes` for CI builds of untrusted content. Each changes config or pipeline behaviour and needs its own approval (decision S2-D15 asks only where to record it).

## 6. Proposed File Changes

| File | Change |
| --- | --- |
| `packages/{cli,core,config,adapters,indexing,runtime-browser,ui}/package.json` | Remove `private`; add `repository`, `homepage`, `bugs`, `keywords` (and `author` if S2-D4); `publishConfig.access` for the six scoped packages; `files` negations and `CHANGELOG.md`; CLI: `schema` in `files`, `./schema.json` export; runtime-browser: `THIRD_PARTY_NOTICES.md` in `files` |
| `package.json` (root) | Scripts `build:publish`, `check-packages`, `check-licenses`; `build` calls `generate-versions.ts` instead of `generate-runtime-version.ts` |
| `scripts/generate-versions.ts` (from `generate-runtime-version.ts`) | Writes the three version modules from the manifests |
| `packages/adapters/src/version.ts`, `packages/indexing/src/version.ts` | Generated header (values unchanged, `0.0.0`) |
| `packages/runtime-browser/package.json` script `build` | Calls the renamed generator |
| `scripts/build-publish.ts` (or a script line) | Clean, map-free `tsc -b`, then the esbuild steps |
| `scripts/check-packages.ts` | Packed-content check and independent installation (section 4.10) |
| `scripts/check-licenses.ts` | Licence allowlist check (if S2-D8) |
| `scripts/build-runtime-browser.ts` | MiniSearch banner (if S2-D10) |
| `packages/runtime-browser/THIRD_PARTY_NOTICES.md` | New (if S2-D10) |
| `scripts/generate-config-schema.ts`, `packages/cli/schema/yoursearch.config.schema.json` | Second schema copy (B-17) |
| `packages/cli/src/commands/init.ts` and CLI tests | New `$schema` path |
| `packages/cli/test/cli.test.ts`, `packages/runtime-browser/test/built-artifacts.test.ts`, `packages/indexing/test/version.test.ts` | Versions from manifests; lockstep assertion |
| Tests for the new scripts | Unit tests of the pure parts (manifest and file-list assertions, licence evaluation), following the existing `scripts/*.ts` test pattern |
| `packages/*/README.md` (7) | Consumer-oriented rewrite, absolute links |
| `examples/documentation/scripts/build-pages.ts` and its test | Repository URLs to internal routes (if S2-D5 (a)) |
| `packages/core/package.json`, `pnpm-lock.yaml` importer entry, TD-04 | Only if S2-D11 (a) is approved |
| `docs/TECHNICAL_DECISIONS.md` | TD-01 maps note and TD-31 open item 7 closed; B-17 path; licence check and notices; S2-D11 outcome |
| `docs/IMPLEMENTATION_ROADMAP.md`, `CONTRIBUTING.md`, `docs/ARCHITECTURE.md`, `docs/CONTENT_MODEL.md`, `docs/SECURITY_AND_PERFORMANCE.md` (2.11 licence check status) | Status and command updates |

No workflow file, no dependency addition, and no lockfile change, unless S2-D11 (a) is approved (one importer specifier).

## 7. Implementation Order

1. **S2.1 Version handling:** `generate-versions.ts`, tests reading manifests, lockstep test.
2. **S2.2 Publish build:** `build:publish` (option A) and `files` negations.
3. **S2.3 Manifests:** metadata, `private` removed, `publishConfig`.
4. **S2.4 Schema in the CLI (B-17):** generator, drift test, `init`, CLI tests.
5. **S2.5 Notices:** banner, `THIRD_PARTY_NOTICES.md`, bundle budgets re-checked.
6. **S2.6 Checks:** `check-packages.ts` (both parts) and `check-licenses.ts`, with tests.
7. **S2.7 READMEs** and the documentation-site link mapping.
8. **S2.8 Docs** updates, full validation, report, commit and push after approval of the result (D-10).

## 8. Validation Commands

```sh
pnpm install --frozen-lockfile          # lockfile unchanged (unless S2-D11 (a))
pnpm run verify                         # format, lint, typecheck, check-deps, Vitest
pnpm build && pnpm bundle-size          # M3 budgets unchanged and green, with the banner
pnpm test:e2e                           # four Playwright suites; the documentation suite covers the README change
pnpm exec vitest run examples/documentation
pnpm determinism                        # hashes equal to 3173229 (versions stay 0.0.0)
pnpm build:publish                      # map-free build
node scripts/check-packages.ts          # pack all seven, inspect, install each independently, import, type-check
node scripts/check-licenses.ts          # allowlist
pnpm build                              # restore development maps
git diff --stat -- pnpm-lock.yaml .github # expected empty
```

Then push `milestone/m5-release` and check CI through the public Actions API (full commit SHA in the `head_sha` filter).

## 9. Acceptance Criteria

1. The packed-content check passes for all seven tarballs with every assertion in section 4.10, part 1.
2. Each package installs independently from its tarball closure in a project outside the workspace, and every exported subpath imports or resolves; the CLI runs `--version`, `init`, and `build --strict`; the TypeScript consumer compiles under `nodenext` and `bundler`.
3. No tarball contains `.tsbuildinfo`, a size report, a `.map` file, or a `sourceMappingURL` comment; the development build still produces its maps.
4. `private` is absent from the seven manifests; `publishConfig.access` is `public` for the six scoped packages; `repository.directory` is correct for each.
5. The version modules are generated from the manifests; the CLI and runtime tests read versions from the manifests; a test asserts lockstep versions.
6. `yoursearch init` writes a `$schema` path inside the `yoursearch` package, and the two schema copies are equal (test).
7. README links are absolute and resolve at HEAD; no README says "Not published yet"; the documentation site keeps internal links for repository documents (if S2-D5 (a)).
8. The licence check passes with no exception (if S2-D8).
9. The runtime bundles carry the MiniSearch notice and stay within the unchanged M3 budgets (if S2-D10).
10. `pnpm run verify`, `pnpm bundle-size`, `pnpm test:e2e`, the documentation tests, and determinism pass locally; CI passes after the push.
11. No package is published, no npm organization or credential exists, no workflow changed, and nothing from S3 started.

## 10. Dependencies on Maintainer Actions

| Action | Needed for | Blocks S2? |
| --- | --- | --- |
| Answer the decisions in section 11 | S2 implementation | Yes (S2-D1, D2, D5, D10, D11 at least) |
| Provide or decline an `author` value | Manifest metadata | No (omitted if declined) |
| Verify npm namespace ownership (TD-31 open item 1) | Any publish (S3 dry run excluded) | No |
| Enable private vulnerability reporting (review C-2) | Release candidate | No |
| Create the protected publish environment | S3 publish job | No |
| Decide the first-publication path once S3 has verified trusted publishing (TD-31 open item 2) | First publish | No |
| Enable GitHub Pages | S5 | No |

## 11. Unresolved Decisions

| # | Decision | Recommendation |
| --- | --- | --- |
| S2-D1 | Remove `private` in S2, or keep it until the release step | Remove in S2; no credentials exist, and the checks then test the real manifests |
| S2-D2 | D-4 mechanism (TD-31 open item 7): map-free publish build (A), no maps anywhere (B), or `files` exclusion only (C) | A, plus the `files` negation as a guard |
| S2-D3 | `homepage` until the documentation site is live | The package folder on GitHub; switch to the Pages URL in S5 |
| S2-D4 | `author` field | Maintainer's choice; omitted unless provided |
| S2-D5 | README link target (`main` or a tag) and the documentation-site mapping | `main`, with a link check; map repository URLs to internal routes in `build-pages.ts` |
| S2-D6 | CLI schema path and synchronization | `packages/cli/schema/yoursearch.config.schema.json`, written by the same generator, drift test, `./schema.json` export |
| S2-D7 | Version constants generated or read at run time | Generated and committed, like `runtime-version.ts` |
| S2-D8 | Licence check in S2 (script) or S3 | S2 script; CI wiring in S3 |
| S2-D9 | Independent install smoke in S2 (needs registry access) | Yes, Node level with `--before` and `--ignore-scripts`; browser lanes in S4 |
| S2-D10 | MiniSearch notice in the runtime bundles | One-line banner plus `THIRD_PARTY_NOTICES.md`; budgets unchanged |
| S2-D11 | MiniSearch `~7.2.0` versus a recorded constant `7.2.0` | Exact pin `7.2.0` in `core` for v0.1.0, TD-04 amended |
| S2-D12 | Exclude the CLI's declaration files | Optional; exclude (no consumer can import them) |
| S2-D13 | Add `CHANGELOG.md` to `files` now | Yes |
| S2-D14 | Script names (`check-packages`, `check-licenses`, `build:publish`) | As proposed |
| S2-D15 | Where to record the cumulative work and memory findings (section 5) | SECURITY_AND_PERFORMANCE section 2.4 "Still open", plus a backlog item; no implementation in M5 unless approved separately |

## 12. Sources for the Trusted-Publishing Assumptions

Third-party, not npm's own documentation; verified in S3 before any decision:

- [How does the first npm publish of a new package work with trusted publishing? (GitHub issue)](https://github.com/a1exk-dev/opencode-status-sidebar/issues/201)
- [Publish npm packages from CircleCI with trusted publishing](https://circleci.com/blog/publishing-npm-packages-with-circleci/)
- [npm Trusted Publishing: OIDC setup for GitHub Actions and GitLab CI](https://npmdigest.com/guides/npm-trusted-publishing)
- [npm trusted publishers (npm documentation)](https://docs.npmjs.com/trusted-publishers)
- [npm trusted publishing with OIDC is generally available (GitHub changelog, 2025-07-31)](https://github.blog/changelog/2025-07-31-npm-trusted-publishing-with-oidc-is-generally-available/)
- [Things you need to do for npm trusted publishing to work](https://dev.to/philnash/things-you-need-to-do-for-npm-trusted-publishing-to-work-46i2)

## 13. Implementation Record (M5 S2, 2026-12-25)

All fifteen decisions were implemented as approved. Nothing was published; no npm organization, credential, trusted publisher, workflow, environment, repository setting, or bundle budget was changed.

**Tarballs after S2** (`pnpm build:publish`, then `pnpm pack`):

| Package | Files (before) | Tarball bytes (before) | Notes |
| --- | --- | --- | --- |
| `yoursearch` | 12 (36) | 12,938 (34,434) | JavaScript only, plus `schema/yoursearch.config.schema.json` |
| `@yoursearch/core` | 47 (92) | 41,432 (73,586) | |
| `@yoursearch/config` | 18 (33) | 14,459 (34,627) | |
| `@yoursearch/adapters` | 35 (68) | 32,760 (74,141) | |
| `@yoursearch/indexing` | 47 (92) | 36,939 (75,143) | |
| `@yoursearch/runtime-browser` | 49 (90) | 110,474 (138,856) | plus `THIRD_PARTY_NOTICES.md` |
| `@yoursearch/ui` | 39 (75) | 42,012 (68,030) | |

No tarball contains a `.map` file, a `sourceMappingURL` comment, `.tsbuildinfo`, a size report, `src/`, `test/`, or `e2e/` content; `pnpm check-packages` asserts the exact file list of each.

**Verification of the approved acceptance requirements:**

- **MiniSearch notice:** `dist/worker.js`, `dist/standalone/worker.js`, and the standalone fallback chunk start with `/*! MiniSearch 7.2.0 | Copyright 2022 Luca Ongaro | MIT License | full notice: @yoursearch/runtime-browser/THIRD_PARTY_NOTICES.md */`; the client entry and shared chunk do not (tested from the esbuild metafile, and in the tarball). `THIRD_PARTY_NOTICES.md` contains MiniSearch's `LICENSE.txt` verbatim (tested against the installed file).
- **Engine version:** `minisearch` is pinned to `7.2.0` (lockfile: the importer specifier only); a test asserts that the pin is exact and equals `ENGINE_VERSION`.
- **Clean publishing build:** `build:publish` deletes the seven `dist` folders before compiling. A module and a map planted in `dist` beforehand were gone afterwards; a module planted after the build made `check-packages` fail with `unexpected file dist/stale-module.js`.
- **Development maps:** 224 map files before the publishing build, none after it, 224 again after `pnpm build`.
- **README links:** a test resolves every repository link in the seven READMEs to a file or folder at HEAD and every same-page anchor to a heading; on the documentation site, links to prepared documents and packages stay internal routes (tested in `build-pages.test.ts`; the DOC suite passed).
- **Licence checker:** tests reject unknown, missing, custom, `UNLICENSED`, `SEE LICENSE IN`, `+`, `WITH`, malformed, and unapproved expressions; `OR` passes with one allowed alternative, `AND` only when every part is allowed.
- **Independent installation:** each package was installed from its tarball and dependency closure into its own npm project outside the repository, imported, and type-checked (`skipLibCheck: false`, `nodenext` and `bundler`); the CLI ran `--version`, `init`, `build --strict`, and three queries over Markdown, MDX, and JSON content.
- **Lockstep:** a test asserts one version across the seven manifests, and `check-packages` asserts exact internal dependency versions and `^` peers.
- **Unresolved, as instructed:** the 10,000-document budget conflict (TD-31 open item 5) and the cumulative build work and memory limitations (SECURITY_AND_PERFORMANCE section 2.4) are documented, with no new limit.

**Deviations from the plan text (none from the decisions):**

1. `build:publish` deletes the `dist` folders instead of running `tsc -b --clean` (section 4.5 option A): `--clean` removes only the outputs of current sources, so it could not satisfy the requirement that stale generated modules can never be packed.
2. The CLI's consumer project installs its dependency closure (five packages), not all seven tarballs (section 4.10 table), following decision 9 ("their dependency closures"); the other packages are covered by their own projects.
3. Every consumer project also installs `@types/node` 22.20.7 (the repository's exact pin), because declarations of the build-time packages reference Node types and the check type-checks with `skipLibCheck: false`. `ui` adds `@types/react` 19.3.3 (also the repository's pin) next to `react` and `react-dom` 19.3.1.
4. `vitest.config.ts` now also collects `scripts/test/**/*.test.ts`, for the tests of the new scripts (not listed in section 6).
5. The documentation site also maps `tree/main/packages/<name>#readme` links (the READMEs' links to other packages) to the package pages, in addition to `blob/main/` links.
6. The ui README's size table was updated to the current measurements, and contributor-only sections (build internals, test suites) were removed from the runtime and ui READMEs; CONTRIBUTING describes the new scripts.
