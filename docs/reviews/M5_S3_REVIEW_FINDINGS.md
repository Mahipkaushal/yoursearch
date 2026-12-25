# M5 Step S3 Review Findings

> Status: **review only.** It reviews [M5_S3_RELEASE_READINESS_PLAN.md](./M5_S3_RELEASE_READINESS_PLAN.md) (`c3e3f99`) and the full-validation state of `milestone/m5-release` at `c3e3f99`. Written 2026-12-25. S3 implementation is **not authorized**. This review changed no code, workflow, manifest, setting, or npm configuration, and published, tagged, or dispatched nothing. The S3 plan itself is not edited: proposed changes are listed in section 7.
> Updated 2026-12-25: the full CI tier, dispatched by the maintainer, passed on `c3e3f99` (run [51771609195](https://github.com/Mahipkaushal/yoursearch/actions/runs/51771609195), section 2.6). Only the validation status changed in this update; the S3 decisions, recommendations, and implementation status are unchanged, and S3 implementation remains unauthorized.
> Updated 2026-12-25 (final decisions): the maintainer decided all remaining S3 items (section 8.2). New evidence E-11 to E-17 (section 3) corrects some earlier statements here. Sections 4 to 7 keep the assessment as written; where they differ, section 8.2 applies. The transparency-log experiment (E-13) is partial evidence only; complete verification is a gate that is still open. S3 implementation, the npm organization, bootstrap phase A, and the trusted-publisher setup remain separately unauthorized.
> Updated 2026-12-25 (implementation): the maintainer has since authorized the S3 implementation only. It is recorded in the plan, section 19. The npm organization, bootstrap phase A, and the trusted-publisher setup remain separately unauthorized.
> Updated 2026-12-26 (security review): the later review of the provenance verifier and the fixes of its findings are recorded in the plan, section 19.6, not here.

**Evidence tags.**

| Tag | Meaning |
| --- | --- |
| **[Repo]** | Checked in the repository, or through GitHub's or npm's public read-only endpoints, on 2026-12-25 |
| **[Doc]** | Stated in official documentation |
| **[Source]** | Read in the npm CLI's own source code (branch `latest` of `npm/cli`, version 12.2.3) |
| **[Assumption]** | Not established by an official source |
| **[Recommendation]** | This review's proposal |

Account-specific facts (scope or user-name ownership, org availability, similarity rejection) are **never inferred from anonymous 404 responses**.

---

## 1. Summary

1. **Full validation passed on `c3e3f99`** (section 2.6). The maintainer dispatched the full CI tier against `milestone/m5-release`, without a workflow change and without a merge. Run [51771609195](https://github.com/Mahipkaushal/yoursearch/actions/runs/51771609195) passed on its first attempt:
   - all six test jobs (Ubuntu, Windows, and macOS on Node 22 and Node 24);
   - the browser tests;
   - the cross-platform determinism comparison over all six reports;
   - bundle sizes within their budgets.

   This review could not dispatch the run itself (section 2.2). The full run covers **every M5 code change through S2**. The later report commit `0c85699` contains documentation only, and its partial run ([51771712964](https://github.com/Mahipkaushal/yoursearch/actions/runs/51771712964)) passed.
2. **The plan's architecture holds up.** The pack-once design, the publish job with only the OIDC permission and no code, the separate verification, and the "never `changeset publish`" rule are sound. **But the first-publication bootstrap should be revised before it is authorized**: stage a code-free placeholder version, not the real `0.1.0` tarballs (revision V-1).
3. **New source evidence settles two of the plan's open questions, client side** (section 3):
   - `npm stage publish` is a subclass of `npm publish`. It takes the same arguments, including a tarball path, and runs the same provenance code. **[Source]**
   - npm's *automatic* provenance switches on only when a registry lookup reports the package as public. If that lookup fails, npm logs it and continues without provenance. **[Source]**

   So the plan's "no `--provenance` flag needed" is unsafe for a first CI publication. The publish command should pass `--provenance` explicitly, so a missing attestation fails instead of passing silently (revision V-2).
4. **Two plan statements need correcting:**
   - "a package's first publication always gets `latest`" comes from Changesets documentation, not from npm (V-9);
   - it is not documented what counts as the "first successful publish" that stops a trusted-publisher configuration from expiring after 2 days (V-4).
5. **Decisions for the maintainer:** twelve, in section 8. The most consequential are:
   - authorizing the revised bootstrap and the npm organization (both change TD-31 D-2 and D-6 terms);
   - staged publishing as the standing release model;
   - the 10,000-document corpus handling and the F-5 criteria (O-1, O-5).

## 2. Full Validation Status

### 2.1 Can the full tier be dispatched against this branch? **Yes** **[Repo] [Doc]**

| Requirement | Finding |
| --- | --- |
| The workflow has a manual trigger | `ci.yml` declares `workflow_dispatch` with the boolean input `full` (default `true`) |
| The workflow exists on the default branch (needed for any dispatch) | Yes. `ci.yml` on `main` contains `workflow_dispatch` and `full` (contents API). **[Doc]** "To trigger the workflow_dispatch event, your workflow must be in the default branch." |
| The workflow can run on another branch | Yes. The dispatch names a branch or tag, and the run uses that ref's workflow files and its head commit. `.github/` on `milestone/m5-release` is identical to `main` (`git diff origin/main...HEAD -- .github` is empty) |
| Full tier content | Linux, macOS, and Windows x Node 22 and 24 (six test jobs, each with format, build, lint, typecheck, `check-deps`, tests, and a determinism report; the bundle gate on Linux Node 24); `browsers (ubuntu-latest, Node 24)` (four Playwright suites in Chromium, Firefox, and WebKit); then `cross-platform determinism`, which requires all six reports |
| Interference with push runs | None. The concurrency group includes the event name (`ci-workflow_dispatch-<ref>`), so a dispatch neither cancels nor is cancelled by push runs |

### 2.2 Why this review did not trigger it **[Repo]**

A dispatch is an authenticated API call (`POST /repos/{owner}/{repo}/actions/workflows/ci.yml/dispatches`) or a click in the web UI. In this environment:

- `gh` is not installed;
- `GH_TOKEN`, `GITHUB_TOKEN`, and `GH_ENTERPRISE_TOKEN` are unset;
- `origin` is an SSH remote, which can push but cannot call the REST API.

The Windows credential manager is configured for git. Extracting a token from it to call the API would use the maintainer's credentials beyond what was asked, so it was not done.

### 2.3 The exact-commit limitation **[Doc]**

- **A dispatch selects a ref, not a commit.** The REST API: "The git reference for the workflow. The reference can be a branch or tag name." A dispatch on `milestone/m5-release` runs whatever the branch head is **at dispatch time**.
- **Pushing this report moves the head.** It goes from `c3e3f99` to a docs-only commit. A dispatch after that push validates the new head, not `c3e3f99`.
- **Targeting `c3e3f99` after the head moves needs a ref pointing at it:** a tag, which is not allowed in this task, or another branch, which is a repository change not requested. Neither is recommended.
- **Practical answer:**
  - (a) dispatch **before** this report is pushed, if a run on exactly `c3e3f99` is required; or
  - (b) dispatch on the new head after the push. That commit differs from `c3e3f99` only by `docs/reviews/M5_S3_REVIEW_FINDINGS.md`, as `git diff c3e3f99 HEAD --stat` shows. TD-27 requires the full run on the **head** commit before milestone acceptance anyway, so (b) is also what acceptance needs.
- **No merge is needed in either case.**
- **Outcome:** option (a) was used. The maintainer dispatched before this report was pushed, and the run recorded `head_sha` `c3e3f99` (section 2.6).

### 2.4 How to obtain the full run (maintainer)

1. GitHub > `Mahipkaushal/yoursearch` > **Actions** > **CI** > **Run workflow**.
2. **Use workflow from:** branch `milestone/m5-release`. Leave **Full matrix (Linux, macOS, and Windows) and cross-platform determinism** ticked (the default). Click **Run workflow**.
   - Equivalent with the GitHub CLI: `gh workflow run ci.yml --ref milestone/m5-release -f full=true`.
3. Timing: GitHub has assigned no macOS runners to this repository's full-tier jobs in the IST evening and late night (M4 history). Dispatch in the IST morning or early afternoon. If the macOS jobs stay queued, re-run them later in the same run, so all six reports come from one run (the determinism job downloads them by pattern).
4. Check afterwards:
   - the run's `head_sha` is the intended commit (`c3e3f99e3905e4be33eb91cd61d851f74e381b95`, or the report commit);
   - six `validate / test (...)` jobs and `validate / browsers (ubuntu-latest, Node 24)` passed;
   - `validate / cross-platform determinism` **passed** (not skipped);
   - the bundle annotation of the Linux Node 24 job is within the budgets.

### 2.5 Current evidence **[Repo]**

| Run | Event, commit | Tier | Result |
| --- | --- | --- | --- |
| [51766449462](https://github.com/Mahipkaushal/yoursearch/actions/runs/51766449462) | push, `c3e3f99` | partial | Success. gate, `test` on Linux and Windows x Node 22 and 24, `browsers` passed. Determinism skipped (by design). Bundles: worker 21,696 / 22,000; fallback 20,842 / 21,500; client initial 6,356 / 6,750; consumer initial 6,359 / 6,750. Node 20 deprecation warning for the `@v4` actions |
| [51761857323](https://github.com/Mahipkaushal/yoursearch/actions/runs/51761857323) | push, `8bcd3a8` (S2) | partial | Success |
| [51771609195](https://github.com/Mahipkaushal/yoursearch/actions/runs/51771609195) | dispatch, `c3e3f99` | **full** | **Success** (first attempt; section 2.6) |
| [51771712964](https://github.com/Mahipkaushal/yoursearch/actions/runs/51771712964) | push, `0c85699` (this report, documentation only) | partial | Success. gate, `test` on Linux and Windows x Node 22 and 24, `browsers` passed. Determinism skipped (by design) |
| [51130736619](https://github.com/Mahipkaushal/yoursearch/actions/runs/51130736619) | dispatch, `milestone/m4-ui` `1c6fd61` | full | Success (attempt 3; the previous full run in the repository) |

**Status: full M5 validation is complete for all code changes through S2** (section 2.6). Before run 51771609195, S1, the S1 follow-up, and S2 had only partial-tier evidence. Those changes (adapters, packaging, version generation) touch determinism-relevant code, so the full run was material, not a formality.

Local evidence gathered in this review: `pnpm audit --prod --audit-level high` reports "No known vulnerabilities found" (pnpm 11.29.0). The working tree was clean before this report.

### 2.6 Completed full validation (2026-12-25) **[Repo]**

The maintainer dispatched the full tier (`workflow_dispatch`, `full` input on) on `milestone/m5-release` while its head was `c3e3f99`, before this report was pushed.

| Item | Evidence |
| --- | --- |
| Run | [51771609195](https://github.com/Mahipkaushal/yoursearch/actions/runs/51771609195), workflow CI, event `workflow_dispatch` |
| Commit | `c3e3f99` (`c3e3f99e3905e4be33eb91cd61d851f74e381b95`) |
| Attempt and duration | First attempt. Created 10:36:56 UTC, completed 10:44:22 UTC: about 7.5 minutes |
| Test jobs (6) | `validate / test` on `ubuntu-latest`, `windows-latest`, and `macos-latest`, each with Node 22 and Node 24: **all passed** (format, build, bundle gate on Linux Node 24, lint, typecheck, dependency boundaries, tests, determinism report) |
| Browser tests | `validate / browsers (ubuntu-latest, Node 24)`: **passed** (the four Playwright suites in Chromium, Firefox, and WebKit) |
| Cross-platform determinism | `validate / cross-platform determinism`: **passed**. It ran (not skipped), required all six reports, and compared them |
| Bundle sizes (authoritative Linux Node 24 job, gzip 9) | Worker 21,696 of 22,000; main-thread fallback 20,842 of 21,500; client initial 6,356 of 6,750; consumer initial 6,359 of 6,750: **all within their budgets** |
| macOS runners | Both macOS jobs started immediately (no queueing) |

**Coverage.** `c3e3f99` contains every M5 code change through S2:

| Commit | Content |
| --- | --- |
| `afd3538` | S0, documentation |
| `f4280b4` | S1 |
| `3173229` | S1 follow-up |
| `8bcd3a8` | S2 |
| `c3e3f99` | The S3 plan; changes only `docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md` relative to `8bcd3a8` |

The full run therefore validates all M5 code through S2 on Linux, macOS, and Windows with Node 22 and Node 24.

**The later report commit.** `0c85699` adds only `docs/reviews/M5_S3_REVIEW_FINDINGS.md` (`git diff --name-only c3e3f99 0c85699`). It contains no code, test, workflow, manifest, or lockfile change. Its push run, [51771712964](https://github.com/Mahipkaushal/yoursearch/actions/runs/51771712964) (partial tier), passed. A separate full run on it adds no validation.

**Not covered by this run:** S3 implementation, which is not authorized and does not exist. Any later code change needs its own full run before milestone acceptance (TD-27).

## 3. New Evidence Gathered in This Review

| ID | Finding | Evidence |
| --- | --- | --- |
| E-1 | `npm stage publish` is implemented as `class StagePublish extends Publish` with the same `params` and `usage` (`<package-spec>`). The shared code says: "you can publish name@version, ./foo.tgz, etc". **A tarball path is accepted by both commands** | **[Source]** `lib/commands/stage/publish.js`, `lib/commands/publish.js` (npm 12.2.3) |
| E-2 | The command's documentation says `npm stage publish` "has parity with `npm publish`". Default without an argument: "packs the current working directory" | **[Doc]** `docs/lib/content/commands/npm-stage.md` (npm/cli) |
| E-3 | For a tarball spec, npm reads the manifest from the tarball (`pacote.manifest`), obtains the tarball through `libnpmpack` -> `pacote.tarball`, and computes `dist.integrity` (sha512) from those bytes. It runs no lifecycle scripts for non-directory specs ("only run scripts for directory type publishes") | **[Source]** `publish.js`, `libnpmpack/lib/index.js`, `libnpmpublish/lib/publish.js`. **[Assumption]** that pacote returns a local file byte for byte. The plan's post-publication integrity comparison would detect any difference |
| E-4 | Staged and direct publishes share the OIDC exchange and metadata path. `oidc()` is called with `enableProvenanceAutoConfiguration: true` before the stage/publish branch. `libnpmpublish` builds the same metadata, including the provenance bundle when `provenance === true`, and posts it to `/-/stage/package/<name>` instead of `PUT /<name>`. **Client side, a staged OIDC publish attaches provenance exactly as a direct one does** | **[Source]** `publish.js` lines 152-158, 204-216; `libnpmpublish/lib/publish.js` lines 52-73, 103-190 |
| E-5 | **Automatic provenance is conditional.** It is enabled only when the run is on GitHub Actions with `repository_visibility === 'public'` **and** `libaccess.getVisibility(packageName)` reports the package public. Any error in that block is logged at verbose level ("Failed to set provenance") and publishing continues without it. With an explicit `--provenance`, npm generates it or fails. A new or non-public package needs `access: public`: "Can't generate provenance for new or private package, you must set `access` to public." | **[Source]** `lib/utils/oidc.js` lines 217-244; `libnpmpublish/lib/publish.js` line 238 |
| E-6 | "Staged packages share the same semver version unique index as published packages: you cannot publish a version that already exists as a staged version for that package." "You can stage multiple versions of the same package." "You can still publish packages normally while you have staged packages pending." | **[Doc]** npm-stage command documentation |
| E-7 | A session token "Can stage". `npm publish` with a session token prompts for 2FA. OIDC "trust tokens" can stage and publish "if allowed" | **[Doc]** npm-stage, Token Behavior table |
| E-8 | npm's own best practice: delete bypass-2FA granular tokens; set "Require two-factor authentication and disallow tokens"; "only enable `npm stage publish` on your trust relationships and disable `npm publish`" | **[Doc]** npm-stage, Best Practices |
| E-9 | Creating a package by staging: "This lets you create packages from your automated workflows without a manual first publish." "After package creation, you can manage its settings and configure trusted publishing." | **[Doc]** GitHub Changelog 2026-10-02 (re-read) |
| E-10 | The dispatch API accepts "a branch or tag name" only | **[Doc]** REST API, workflows |
| E-11 | npm documents the fields reviewed for a staged package as "package names, versions, dist-tags, publishers, and SHASUMs". Provenance is not among them. `npm stage view` prints whatever the registry returns | **[Doc]** Staged publishing; **[Source]** `lib/commands/stage/view.js` |
| E-12 | `npm audit signatures` fails on an invalid attestation, but only counts the ones present: missing provenance is **not** a failure. It checks the package name and digest, not an expected repository or workflow. The npm documentation's "missing or invalid signatures or attestations" does not match this source | **[Source]** `lib/utils/verify-signatures.js`, `pacote/lib/registry.js` |
| E-13 | The Sigstore log entry of an npm provenance attestation holds a hash of the statement, the signature, and the certificate (repository, workflow, ref, commit, run), not the tarball digest. **Partial evidence of digest binding:** for the published package `sigstore@5.0.3` (log index 4424130414), the statement was rebuilt from the tarball and the certificate values; the hash and signature matched, and one changed bit in the tarball broke both. **Not verified:** the log's inclusion proof, the certificate chain, and the issuer and workflow identity against expected values. No staged package was used. npm 11.21.3 and 12.2.3 use the same statement code | **[Repo]** partial test on public data; **[Source]** `libnpmpublish/lib/provenance.js` |
| E-14 | `npm trust github` fails without `--allow-publish` or `--allow-stage-publish`. The configuration names a repository, a workflow file, and an optional environment, but no branch or tag | **[Source]** `lib/trust-cmd.js`, `lib/commands/trust/github.js` |
| E-15 | A workflow that names a missing environment creates it, and "the newly created environment will not have any protection rules or secrets configured" | **[Doc]** GitHub, Managing environments |
| E-16 | Batch approval is not atomic: "If one version fails, other versions can still succeed" | **[Doc]** Staged publishing |
| E-17 | A `--dry-run` publish or stage stops before provenance and upload | **[Source]** `lib/commands/publish.js` |

**What remains unverified** (registry side, not visible in client code):

- whether the registry keeps the provenance bundle of a staged version and serves it after approval (a missing bundle is a release verification failure, section 8.2);
- whether approval re-signs or changes anything;
- what counts as the "first successful publish" for the 2-day expiry;
- whether the `0.0.0-stage` placeholder survives the rejection of every staged version.

## 4. Decision-by-Decision Assessment

Classifications: **AP** approved in principle; **CR** needs clarification or revision; **MD** requires an explicit maintainer decision; **EX** blocked by external verification or account settings. Where two apply, the first is the gating one. This is the assessment **before** the decisions; the outcomes are in sections 8.1 and 8.2 and in the plan's section 16.

| ID | Plan decision (short) | Class | Assessment |
| --- | --- | --- | --- |
| S3-D1 | Changesets v3 (`@changesets/cli` 3.2.0 exact), fixed group of seven, public access, default changelog, local `version-packages` with `generate-versions.ts` | **AP** | Matches TD-19 and D-5. v3's patch-only peer bumps are verified **[Doc]**. 3.2.0 is 14 days old and MIT. Clarify at implementation: where the `$schema` points (the installed copy, not a CDN); the transitive dependency review under the admission policy; and the throwaway-clone trial as written evidence |
| S3-D2 | Changesets for versioning and changelogs only; never `changeset publish` or `git-tag` | **AP** | The risk is verified **[Doc]**: `publish` releases any unpublished version, including `0.0.0`. Add a test that no workflow or package script invokes `changeset publish`, `changeset git-tag`, or `npm publish` outside the publish job (V-7) |
| S3-D3 | One annotated `v<version>` tag, created by the maintainer; tag ruleset; GitHub Release by hand | **CR**, EX | Sound, but it relies on the tag ruleset's owner bypass on a personal repository, which is unverified (U-7). Clarify: who creates the tag and from which commit (the merged release commit whose SHA has the full run); whether to sign it (`git tag -s`), optional; and that the preflight, not the person, is the control that binds tag, version, and full-run SHA |
| S3-D4 | Pack once with pnpm, check, checksum, publish those tarballs with the npm CLI, compare `dist.integrity` afterwards | **AP** | Now supported by E-1 and E-3: tarball specs are accepted, integrity is computed from the tarball bytes, and no scripts run. Revisions: an explicit `--provenance` (V-2); iterate an explicit seven-name list and fail on any extra or missing file (V-6); checksums recorded outside the artifact as well (V-5) |
| S3-D5 | Staged publishing for every release (stage-only trust; maintainer 2FA approval); fallback to direct publish if provenance is missing | **MD**, EX | npm recommends it (E-8). Client-side provenance for staged OIDC is verified (E-4); registry retention is not, so the first release must check provenance after approval (and, if `npm stage view` shows it, before). Decision needed: two human gates as the standing model, and whether the fallback (direct `npm publish`, one gate) is pre-authorized or decided at the time |
| S3-D6 | First publication: local `npm stage publish` of the real `0.1.0` tarballs, `npm trust`, `npm stage reject`, then OIDC staging of `0.1.0` | **CR**, MD, EX | Works on paper but is fragile. The staged real `0.1.0` occupies the version index until rejected (E-6). An accidental approval, or an accidental `npm publish` (which a session allows after 2FA, E-7), releases `0.1.0` from a laptop without provenance. It also ties name creation to release day. **Revise to a code-free placeholder version** (V-1), add `npm stage list` checks and `npm logout` (V-3), and treat the 2-day expiry conservatively (V-4). Needs authorization (TD-31 D-6) and the org (S3-D7) |
| S3-D7 | Create the free npm org `yoursearch`; the unscoped name is created by the bootstrap | **MD**, EX | Account-specific and unverifiable anonymously. A 404 only says no package document exists; it says nothing about the `yoursearch` org or user name, or about npm's similarity rules. **[Doc]**: a scope is a user or org name, and the org name becomes the scope. **[Assumption]**: creating the org reserves `@yoursearch`. Decision: authorize the org (amends D-2), and decide in advance what happens if the name is refused (stop and decide; no automatic fallback). Add: require 2FA for org members, and no other members (V-10) |
| S3-D8 | `workflow_dispatch` only; `mode` dry-run or stage; environment `npm-publish` (tag rule `v*`, maintainer reviewer, Prevent self-review off, admin bypass off) | **AP**, EX | The controls are documented **[Doc]**. Self-approval with Prevent self-review off is **[Assumption]**, though consistent with the docs. Operational once M-5 exists. Clarify that the environment approval is a deliberate-action control, not four-eyes review (accepted for a single maintainer) |
| S3-D9 | Preflight; full-CI evidence on the SHA; licence check; `pnpm audit --prod --audit-level high`; `check-packages`; Node 22.18.0 and 26 lanes; no caches | **MD** | Design sound. `pnpm audit` works today with no findings (section 2.5). Decision: the audit threshold (`high`), and what happens when an advisory has no fixed version (block, or documented exception). Clarify that the full-CI evidence check matches the determinism job of the same run attempt |
| S3-D10 | Separate `release-verify.yml`: integrity, exact ranges, provenance, `latest`, `npm audit signatures`, registry CLI smoke; GitHub Release by hand | **CR** | Sound separation. Missing: the input naming the release run whose artifact holds `integrity.json` (the plan names only `version`) (V-8). **[Assumption]** the registry field for attestations (`dist.attestations`) is the right one to assert. Confirm on the first release, or use `npm audit signatures` output as the authority |
| S3-D11 | SHA pins at current majors with comments; explicit job permissions; timeouts; release jobs cacheless | **AP** | Pins verified **[Repo]**: commits, at least 7 days old, node24. Caution: four actions jump several majors (artifact actions v4 to v7/v8). The implementation must read their release notes, and keep the determinism job's `pattern` and `merge-multiple` download working. Before enabling the pin-enforcement setting, confirm that it accepts the local reusable call `./.github/workflows/ci-matrix.yml` (V-11) |
| S3-D12 | `check-licenses` in CI; new `packages` job (`build:publish` + `check-packages`) in both tiers | **MD** | Technically sound. It moves an item from S4 to S3 and adds registry-dependent work (third-party installs) to every PR run. Decision: accept the scope move and the network dependency, or run `check-packages --contents-only` per PR and the full install in the release workflow only |
| S3-D13 | No workflow lockfile in v0.1 | **AP** | Reasoned: the `gh actions-lock` extension, unclear personal-account coverage, unlocked reusable calls. Revisit after v0.1 |
| S3-D14 | Dependabot for `github-actions` only (weekly, grouped, 7-day cooldown) | **MD** | Reverses the review's C-12 deferral (for actions only). Reasonable maintenance for SHA pins. Decision required |
| S3-D15 | No dependency-review action or GitHub attestations in v0.1 | **AP** | npm provenance covers the packages |
| S3-D16 | RC = commit on `main` with full CI and a `release.yml` dry run; nothing published | **AP** | Consistent with D-6. Correct the rationale (V-9): "a first publication always takes `latest`" comes from the Changesets prerelease guide, not npm; npm's own rule is that a prerelease needs an explicit `--tag` **[Doc]** |
| S3-D17 | Version PR prepared locally on `release/v<version>` | **AP** | Consistent with D-5; no write-permission workflow |
| S3-D18 | `RELEASING.md`, `SECURITY.md`, TD and SECURITY updates | **AP** | Add: account security prerequisites (V-10) and the bootstrap hygiene (V-3) to `RELEASING.md` |
| S3-D19 | Repository protections M-1, M-4 to M-9 | **EX** | Maintainer settings. **M-1 (private vulnerability reporting) is a release blocker and can be done now.** M-4 (a) only after the pinned workflows are on `main`, and only after V-11 |
| S3-D20 | O-1 and O-5 decided before the RC; O-2 and O-3 documented limitations; O-4 freeze | **MD** | See section 5.10. O-3's statement about default heap sizes on CI runners is **[Assumption]** and should be checked or removed |

## 5. Review of the Focus Areas

### 5.1 First-publish bootstrap with `npm stage publish`

**Verified.**

- Staging creates a missing package **[Doc]** (E-9, npm-stage).
- The placeholder `0.0.0-stage` is public **[Doc]**.
- Trust can be configured after creation **[Doc]** (E-9).
- Trust configuration needs an existing package **[Doc]**.
- Rejection is permanent and needs 2FA **[Doc]**.
- A staged version blocks publishing the same version **[Doc]** (E-6).

**Weaknesses of the plan's version.**

- Staging the real `0.1.0` makes the release depend on a correct rejection on release day.
- A slip (approving the wrong staging in the npmjs.com list, or typing `npm publish`) ships `0.1.0` without provenance, permanently: npm versions cannot be reused.
- It also delays name creation to release day, which keeps the squatting window (review N-3) open.

**Recommended revision (V-1).** Bootstrap with a **code-free placeholder**:

- one tarball per name, containing `package.json` and a README only, at a dedicated prerelease version such as `0.0.0-bootstrap.0`;
- staged with an explicit non-`latest` tag (npm requires `--tag` for prereleases **[Doc]**);
- generated by a small script that S3 can provide.

This version can be done **as soon as the org exists**, independent of the release:

1. It creates the seven packages and claims the names early.
2. It surfaces a similarity rejection of `yoursearch` before anything else depends on it.
3. Whatever goes wrong, no product code goes live from a laptop.

On release day: configure the trust relationships, reject the placeholder stagings, confirm `npm stage list` is empty, and run the OIDC stage.

**[Assumption]** whether the package and its `0.0.0-stage` placeholder remain after every staged version is rejected. If they might not, configure trust before rejecting, as the plan already orders.

### 5.2 Tarball paths and staged OIDC provenance

- **Tarball paths:** supported by `npm stage publish` **[Source]** (E-1, E-2). The plan's U-2 can be closed for the client.
- **Staged OIDC provenance:** generated and attached by the client exactly as for a direct publish **[Source]** (E-4). Two gaps remain:
  - (a) Auto-enablement depends on a visibility lookup that silently degrades (E-5). **Pass `--provenance` and `--access public` explicitly** (V-2).
  - (b) Registry retention through approval is not documented. The first release verifies it (U-1 stays open, narrowed).
- **npm version:** the source read is npm 12.2.3. The plan uses the npm bundled with the pinned Node 24 (11.x, >= 11.15.0 asserted). **[Assumption]** that 11.x behaves the same. An explicit `--provenance` makes this moot for provenance. Alternatively, pin the publish job's Node to a version whose bundled npm is known.

### 5.3 `@yoursearch` org and name availability

**Verified.**

- The registry has no package documents for the seven names, or for six confusable names (404) **[Repo]**.
- An org name is its scope **[Doc]**.
- Unscoped names must not be spelled similarly to existing ones **[Doc]**.

**Not known, and not inferable anonymously:**

- whether an npm **user** or **org** called `yoursearch` exists;
- whether creating the org succeeds;
- whether `yoursearch` passes the similarity check (npm's detailed rule is only in a 2017 blog post);
- whether npm applies other typosquatting heuristics.

The only definitive checks are account actions: creating the org (M-3), and creating each package (the bootstrap). Until then, treat availability as **unverified**, not "available".

### 5.4 Exact bytes

With a tarball spec, npm uploads the bytes it obtains from the file and computes sha512 over them **[Source]**. It runs no scripts for tarballs **[Source]**.

The plan's two checks close the loop: `sha256sum -c` before publishing, and `dist.integrity` equality after publishing.

**Residual gap:** `SHA256SUMS` travels inside the same artifact as the tarballs, so it does not detect tampering with the artifact as a whole. Record the sums in the `verify` job's summary as well, and compare them during the bootstrap and the approval (V-5). Optionally also use the artifact digest that `upload-artifact` reports; **[Assumption]** that output exists in v7.

### 5.5 Changesets and the manual `v0.1.0` tag

- Correct, and verified: Changesets cannot produce one `vX.Y.Z` tag in a workspace **[Doc]**.
- Manual tagging is acceptable. Its risks: tagging the wrong commit, or a tag moving. They are controlled by the preflight (tag = lockstep version, commit on `main`, full run on the SHA), the tag ruleset (U-7), and release immutability after the GitHub Release.
- The workflow definition used by a stage run is the one at the tagged commit, because the dispatch is on the tag. That is desirable.
- The throwaway-clone trial must show seven packages at `0.1.0` and an unchanged lockfile before S3 is accepted, as the plan states.

### 5.6 SHA pinning, permissions, environments, reviewers, OIDC

- **Sound:**
  - only one job holds `id-token: write`;
  - workflow-level `permissions: {}`;
  - no `pull_request_target`;
  - cacheless release jobs;
  - the environment tag rule;
  - admin bypass off;
  - trust bound to `release.yml` plus the environment.
- **Gaps:**
  - V-11 (pin enforcement against the local reusable workflow);
  - the owner's own account security, which the plan does not list (V-10). The environment approval and the tag ruleset bypass are only as strong as the maintainer's GitHub account. GitHub 2FA (preferably a passkey or security key) is a prerequisite, as is npm 2FA with a security key and stored recovery codes.
- **Not verified for personal repositories:** the pin-enforcement setting (U-6) and the tag-ruleset owner bypass (U-7). M-4 and M-6 will show them.

### 5.7 Separation of build, staging, approval, and registry verification

The separation is clear:

| Stage | Runs code | Permissions | Gate |
| --- | --- | --- | --- |
| `verify` | yes (from the tag) | `contents: read`, `actions: read` | none |
| `node-lanes` | yes | `contents: read` | none |
| `publish` | no code | `id-token: write` only | environment approval |
| npm approval | n/a | maintainer, 2FA | npm 2FA |
| `release-verify` | yes | read-only | none |

Missing pieces:

- V-8, the run-id input of `release-verify`;
- a **local pre-approval check**: the maintainer should compare each staged tarball's sha512 with the recorded values before approving. OIDC tokens cannot run `npm stage download` (E-4 context, [Doc]), but the maintainer's session can. A small script for this belongs in S3 (V-12).

### 5.8 Accidental publication of unintended versions or packages

**Paths closed by the design:**

- no workflow but `release.yml` can mint OIDC, and only in stage mode, on a `v*` tag, after environment approval;
- trust is stage-only;
- going live needs 2FA;
- `changeset publish` is never used;
- the preflight binds the tag to the lockstep version.

**Paths that remain, outside CI:**

- the maintainer's local session after the bootstrap (`npm publish` from a working tree works with 2FA, E-7);
- a future `changeset publish` typed locally.

Mitigations:

- `npm logout` after every bootstrap or approval session (V-3);
- "Require two-factor authentication and disallow tokens" per package, which still allows a 2FA session publish, so it is hygiene and not a barrier;
- the V-7 test;
- inside the job, an explicit seven-name allowlist and a file count check (V-6).

**Unintended package names:** only the seven names in the `PUBLISHED` list are ever passed to npm, and the private workspace packages carry `private: true`, which npm refuses to stage **[Doc]**.

### 5.9 Security implications of the manual bootstrap

| Concern | Assessment | Mitigation |
| --- | --- | --- |
| Credentials on a workstation | An `npm login` session token is written to `~/.npmrc`. A compromised workstation could stage (no 2FA needed) but not approve (2FA) | Web login with a security key; `npm logout` afterwards; confirm no token remains in `~/.npmrc` |
| What goes to the registry | Plan: real `0.1.0` tarballs. Revised: code-free placeholders | V-1 |
| Accidental live release | Possible with the plan's version (approval or `npm publish`) | V-1 makes the worst case a placeholder prerelease under a non-`latest` tag, which can be deprecated |
| Name squatting window | Open until the bootstrap | V-1 allows the bootstrap right after the org exists |
| Artifact integrity on download | Self-referential checksums | V-5 |
| Account takeover | Single maintainer: one account controls GitHub approval and npm approval | 2FA with security keys on both, recovery codes stored offline, org 2FA requirement (V-10) |
| No token anywhere | Preserved by the plan and by V-1 | - |

### 5.10 Performance and the 10,000-document budget decisions

**Verified state:**

- The M1 synthetic 10,000-document corpus (27.5 MiB raw, 7.52 MiB gzip) exceeds the default budgets (25 MiB raw failure, 5 MiB gzip failure). TD-31 open item 5 is still open.
- The F-5 criteria are not confirmed (open item 6).
- Cumulative build work and per-document memory are documented limitations (SECURITY section 2.4).

**The plan's O-1 proposal** (a 10,000-document corpus generated to fit the defaults, plus one diagnostic run of the M1 corpus with raised limits) is workable. It carries a presentation risk: a corpus made to fit can read as tailored evidence. If chosen:

- the published statement must give the corpus's document count, average size, and raw and gzip index sizes;
- it must state that the M1 synthetic 10,000-document corpus does not fit the defaults;
- it must say that v0.1's capacity is bounded by the index budgets, not by a document count. This follows the section 5.6 reporting rule of SECURITY_AND_PERFORMANCE.

The alternatives are a decision for the maintainer:

- (b) state the capacity in index bytes only, and run the M1 10,000-document corpus with raised limits as a diagnostic;
- (c) reduce "large-project validation" to the largest synthetic corpus that fits the defaults, with its count reported.

**O-3 correction:** the plan's remark that the default heap on typical CI runners is larger than 1 GiB is **[Assumption]**. The S5 guide should state the measured peak (about 600 MiB per document at the limits) and how to raise the heap, without claiming runner defaults.

**Classification:**

| Item | Before the RC? |
| --- | --- |
| O-1 and O-5 | Maintainer decisions required before the RC (they decide what S6 measures and what blocks) |
| O-2 and O-3 | Can remain documented limitations for v0.1 |
| O-4 (worker headroom 304 B) | A constraint on any pre-release runtime change, not a blocker |

None of these blocks S3 itself.

## 6. Critical Risks and Missing Evidence

| ID | Risk or gap | Severity | Status |
| --- | --- | --- | --- |
| K-1 | No full-tier run on any M5 commit (S1, S1 follow-up, S2, S3 plan) | High (acceptance gate) | **Resolved 2026-12-25:** full run 51771609195 passed on `c3e3f99` (section 2.6). Later code changes need their own full run |
| K-2 | Private vulnerability reporting disabled while `SECURITY.md` points to it | High (release blocker C-2) | Maintainer, M-1, can be done now |
| K-3 | Namespace unverified: org, user name, similarity | High (a rename is expensive) | Account actions M-3 and the bootstrap; revised bootstrap brings this forward |
| K-4 | Provenance could be silently skipped by automatic detection | Medium | V-2: explicit `--provenance --access public` |
| K-5 | Registry retention of staged provenance after approval | Medium | Verified at the first release. If missing: release verification failure, deprecation where appropriate, corrective release; direct publishing needs a separate approval (section 8.2) |
| K-6 | 2-day trusted-publisher expiry: whether staging or approval counts as the "first successful publish" | Medium | V-4: same-day sequence, approval included |
| K-7 | Release-day bootstrap with real tarballs can ship `0.1.0` without provenance through one slip | Medium | V-1 |
| K-8 | `release.yml` cannot be dispatched until the milestone is on `main` | Medium (sequencing) | Decision on when to merge (section 8, item 9) |
| K-9 | Major upgrades of the artifact actions may change download semantics used by the determinism job | Medium | Release-note review; the full run after S3 (V-11) |
| K-10 | Single maintainer: account compromise defeats both human gates | Medium | V-10 |
| K-11 | Unverified on personal repositories: pin enforcement, tag-ruleset bypass, self-approval | Low to medium | Observed when M-4 to M-6 are configured |
| K-12 | The attestation check that approval depends on is only partly demonstrated (E-13), and no complete verifier exists | High (blocks approval) | Gates U-14 and U-15; the verifier and its tests (section 8.2, item 1) |

## 7. Proposed Revisions to the S3 Plan

These are proposals. The plan is not edited until the maintainer decides.

| ID | Revision | Affects |
| --- | --- | --- |
| V-1 | Bootstrap with code-free placeholder tarballs at a dedicated prerelease version under a non-`latest` tag, generated by a new script; do it right after the org exists; reject the placeholder stagings on release day after configuring trust | S3-D6, section 6.9, M-10, section 8 (new script) |
| V-2 | The publish command passes `--provenance --access public` explicitly; a provenance failure fails the job | S3-D4, S3-D5, section 6.7 |
| V-3 | Bootstrap and approval hygiene: web login with a security key, `npm stage list` empty before the OIDC run, `npm logout` afterwards, no token in `~/.npmrc` | section 6.9, `RELEASING.md` |
| V-4 | Treat the 2-day expiry as requiring the *approved* release within 2 days of creating the trust relationships: create them on release day, after the dry run and before the stage run | section 6.9, M-11 |
| V-5 | `verify` also writes the SHA-256 and sha512 values into the job summary; the bootstrap and approval steps compare against those, not only against `SHA256SUMS` from the artifact | sections 6.6, 6.9 |
| V-6 | The publish loop iterates the explicit seven names in dependency order, maps each to exactly one tarball, and fails on a missing or extra file | section 6.7 |
| V-7 | A workflow test asserts: no `changeset publish`, `changeset git-tag`, `pnpm publish`, or `npm publish` (other than `--dry-run`) in any workflow except the publish job; no package script that publishes | section 11 |
| V-8 | `release-verify.yml` takes `release_run_id` (validated as digits) along with `version`, and downloads `integrity.json` from that run | section 6.8 |
| V-9 | Correct the RC rationale: the "first publication gets `latest`" statement comes from the Changesets guide; npm requires an explicit `--tag` for prereleases | S3-D16, section 6.6 |
| V-10 | Add account prerequisites: GitHub 2FA (passkey or security key) and npm 2FA (security key), recovery codes stored offline, org "require 2FA for members", no other org members | section 9 (new M-0), `RELEASING.md` |
| V-11 | Before enabling "Require actions to be pinned to a full-length commit SHA", confirm on a branch run that the local reusable workflow call is accepted; read the artifact actions' release notes for download and merge changes | S3-D11, M-4 |
| V-12 | Add a local maintainer script that runs `npm stage list` / `npm stage download` for the seven packages and compares each staged tarball's sha512 with the recorded values before approval | sections 6.7, 6.9, 8 |
| V-13 | Close the plan's U-2 for the client side (tarball paths, E-1); narrow U-1 to registry retention (E-4); remove the O-3 runner-heap claim | sections 4, 12, 14 |

## 8. Decisions You Must Make

1. **Full validation:** *done.* You dispatched the full CI tier on `c3e3f99` before this report was pushed, and it passed (run 51771609195, section 2.6). No decision remains.
2. **S3 implementation:** authorize it, with or without the revisions of section 7.
3. **npm organization (S3-D7):** authorize creating the free org `yoursearch` (amends TD-31 D-2), and the rule if it is refused (stop and decide).
4. **First-publication bootstrap (S3-D6 with V-1):** authorize the placeholder bootstrap and its timing (right after the org, or on release day). TD-31 D-6 requires this separate authorization.
5. **Staged publishing (S3-D5):** adopt it as the standing release model (two human gates). Decide whether the fallback to direct `npm publish` from the protected job is pre-authorized or decided when needed.
6. **Explicit provenance (V-2):** a missing attestation fails the publish (recommended), or automatic detection is accepted.
7. **Audit policy (S3-D9):** the threshold, and the handling of an advisory without a fix.
8. **CI scope (S3-D12):** the full `check-packages` (with registry installs) on every PR, or `--contents-only` per PR and the full check in the release workflow only.
9. **Merge timing:** `release.yml` is dispatchable only from `main`. Decide when `milestone/m5-release` merges (after S6 with the RC dry run on `main`, or earlier).
10. **Dependabot for GitHub Actions (S3-D14):** adopt now, or keep C-12 deferred.
11. **O-1, the 10,000-document corpus:** option (a), (b), or (c) of section 5.10.
12. **O-5, the F-5 criteria:** confirm functional-failure-only blockers, or amend.

**Settings and account actions only you can perform** (not decisions, but on the path):

| Action | Timing |
| --- | --- |
| M-1 private vulnerability reporting | now |
| V-10 account 2FA | now |
| M-4 (b) to (d) Actions settings | now |
| M-5 environment | before the first stage run |
| M-6 tag ruleset | before tagging |
| M-7 branch ruleset | after S3 merges |
| M-8 release immutability | before the GitHub Release |
| M-9 dependency graph | with Dependabot |

### 8.1 Maintainer Decisions (2026-12-25)

The maintainer decided items 2 to 12 on 2026-12-25 (item 1 was done earlier, section 2.6). They are recorded in [TECHNICAL_DECISIONS TD-31](../TECHNICAL_DECISIONS.md) ("M5 S3 decisions") and reflected in the S3 plan (amendment 2, its section 18). **S3 implementation, the npm organization, and the bootstrap remain unauthorized.**

| Item | Decision | Differs from this review's recommendation |
| --- | --- | --- |
| 2. S3 implementation | Authorize after a final decision review; not authorized yet | - |
| 3. npm organization (S3-D7) | Deferred until the maintainer is ready to claim the namespace, but created **before `milestone/m5-release` merges to `main`** | Timing added: a latest point instead of "now" |
| 4. Placeholder bootstrap (S3-D6, V-1) | Phase A approved in principle, authorized separately after the organization exists, before the merge to `main` | - |
| 5. Staged publishing (S3-D5) | The standard release method. The direct-publish fallback is **not** pre-authorized; it needs a separate approval | Yes: the plan proposed approving the fallback with S3-D5 |
| 6. Provenance (V-2) | Mandatory; fail if missing. Approval rule: a staged version is approved only if its provenance attestation is visible before approval; otherwise reject the stagings and decide again. *Approval rule replaced by section 8.2, item 1* | Stricter: it closes the U-1 gap at the approval step |
| 7. Audit (S3-D9) | Block high and critical advisories; an advisory without a fix passes only as a documented exception (TECHNICAL_DECISIONS, with a reason and a review date) | - |
| 8. CI scope (S3-D12) | `check-packages --contents-only` on PRs and pushes; the full consumer installation runs in release validation | Yes: the plan proposed the full check on every PR |
| 9. Merge timing | After S6, at RC readiness | - |
| 10. Dependabot (S3-D14) | Weekly GitHub Actions updates; npm ecosystem deferred | - |
| 11. O-1, 10,000-document corpus | Option (b): capacity reported in index bytes; the existing corpus runs as a diagnostic with raised limits (TD-31 D-9 amended) | - |
| 12. O-5, F-5 criteria | Functional failures block the release; performance measurements are reported separately | - |

**Implementation notes for these decisions** (recorded, not decisions):

- **Audit exceptions:** S3 uses pnpm's audit ignore configuration for a documented exception, with the exact pnpm 11 setting confirmed at implementation (**[Assumption]** until then).
- **Provenance visibility** (*superseded by section 8.2, item 1*): whether `npm stage view` shows provenance is not documented. If it does not, the rule means the first staged release cannot be approved as is, and the next step needs a new decision (for example, the separately approved direct-publish fallback). The runbook says so explicitly.

### 8.2 Final Maintainer Decisions (2026-12-25)

Made after the final decision review of S3-D1 to D4, D8, D10, D11, D13, and D15 to D19. Recorded in TD-31 ("M5 S3 final decisions") and the S3 plan (amendment 3, its section 16.2).

| Item | Decision |
| --- | --- |
| 1. Provenance | **Before approval:** valid signed attestations in the Sigstore transparency log for all seven staged packages, verified for the exact tarball digest, repository, approved release workflow, tag, and commit. This needs successful cryptographic verification of the inclusion proof, signature, certificate chain, issuer, and expected workflow identity. Missing or invalid evidence blocks approval, and **approval stays blocked until the complete verifier is implemented and tested**. **After approval:** the registry must still associate the provenance with each package, and that provenance must pass the same complete cryptographic verification. If not, it is a release verification failure, never waived silently, with deprecation where appropriate and a corrective release |
| 2. Retag rule (S3-D3) | The tag may be recreated only while no package is live at its version, all staged versions of it have been rejected, and no GitHub Release exists. Full CI and the release preflight are repeated on the corrected commit. Once anything is live, a new version is used and the tag never moves |
| 3. S3-D1, D2, D4, D8, D10, D11, D13, D15 to D19 | Approved with the amendments and safeguards of the final decision brief |
| 4. S3-D9 | Confirmed in full: preflight, full CI on the exact release commit, Node 22.18.0 and Node 26, no caches in release jobs, and the audit policy with explicitly approved, documented exceptions |
| 5. Preserved | Changesets never publishes or creates tags. Direct publishing is not pre-authorized. S3 implementation, the npm organization, bootstrap phase A, and the trusted-publisher setup remain separately unauthorized |

**Corrections found in the final decision review** (all folded into the plan):

| Earlier statement | Correction |
| --- | --- |
| Provenance must be visible in npm before approval (section 8.1) | npm documents no such display (E-11). The transparency log is to be checked instead. E-13 supports the digest part only; the complete check is still to be built |
| `npm audit signatures` can be the authority for provenance (S3-D10, section 4) | It does not report missing provenance (E-12). `release-verify.yml` requires and checks it explicitly |
| `release-verify.yml` reuses `check-packages` unchanged (plan 6.8) | Its 7-day release-age filter would exclude the new version. The seven names are exempted |
| `release.yml` can only be dispatched from the default branch's definition (plan 6.10) | A dispatch uses the selected ref's file (sections 2.1 and 5.5 here). The protected environment is the barrier, and it must exist before any trust configuration (E-14, E-15) |
| The recorded digests are compared with the job summary by every check (V-5) | `verify`'s job outputs serve the workflow, the summary serves the maintainer's local check, and the artifact and the attestation serve `release-verify.yml` |
| The first dry run after the milestone merge validates the RC (section 9, item 7) | It is a pipeline check. The RC is the merged version-PR commit |
| The V-7 test covers every publish command | It omitted `npm stage publish`, `npm stage approve`, and `npm dist-tag` |
| `npm trust github` without a permission flag (plan 6.9) | `--allow-stage-publish` is required (E-14) |
| The rehearsal exercises provenance (plan R-2) | A dry run stops earlier (E-17). The first `stage` run is the first real test |
| A branch run confirms pin enforcement before the setting is enabled (V-11) | It can only be observed with the setting on |

**The first staged release is a verification-only gate (item 1).** It stays unapproved until all seven packages pass the complete provenance verification. Successful staging, or an attestation that is merely visible (in npm, the job log, or the transparency log), is never sufficient for approval. E-13 tested digest binding on a published package; the verification of actual staged packages has not been tried (U-14).

**Interpretation recorded with item 2:** "live" means live at the version being released. After bootstrap phase A, npm's public `0.0.0-stage` placeholders exist for every package, so a literal reading would never permit a retag.

**Still unresolved:** the plan's section 14. The items that matter most to these decisions are U-1 (does the registry keep staged provenance), U-7 (owner bypass of the tag ruleset, which retagging needs), and U-13 to U-15 (the environment check, the verifier on real stagings, and how the verifier does its Sigstore checks). **U-14 and U-15 are gates:** no staged package is approved while either is open. npm's bundled Sigstore code is not assumed to be reusable, and a new dependency needs a separate maintainer approval.

## 9. Recommended Next Sequence

1. **Now (maintainer):**
   - ~~dispatch the full CI tier on `milestone/m5-release`~~ done: run 51771609195 passed on `c3e3f99` (section 2.6);
   - enable private vulnerability reporting (M-1);
   - check GitHub and npm 2FA (V-10);
   - set the Actions settings M-4 (b) to (d).
2. ~~**Maintainer decisions:** section 8, items 2 to 12~~ done: sections 8.1 and 8.2.
3. ~~**Plan revision (Claude Code, when asked):** fold the accepted revisions into the S3 plan as a dated amendment~~ done: amendments 1 to 3.
4. **S3 implementation (Claude Code, when authorized):** in the plan's section 10 order, with V-2, V-5 to V-8, and V-12. Push; partial CI; then a full CI dispatch on the S3 head; S3 acceptance.
5. **Namespace (maintainer, when authorized, independent of S3):**
   - create the org (M-3);
   - run the placeholder bootstrap (V-1) with the S3 script, to claim the names and surface a similarity rejection early;
   - log out.
6. **S4, S5, S6:** consumer journey, documentation and Pages, performance sanity (O-1 and O-5 are decided, section 8.1).
7. **Merge `milestone/m5-release` to `main`** (maintainer, PR). Then a full CI run on `main` and a first `release.yml` dry run (S7), which is a pipeline check. Then set the branch ruleset (M-7), and, before tagging, the environment (M-5) and the tag ruleset (M-6).
8. **Version PR, tag, stage, approve, verify (S8):**
   - merge the version PR and freeze merges to `main`; run full CI and a dry run on that commit (the RC); then tag it;
   - confirm the environment's protections, then create the trust relationships on release day (V-4);
   - reject the placeholders;
   - run the OIDC stage, then the local sha512 check and the complete attestation verification (V-12, section 8.2), and only then the npm approval;
   - run `release-verify.yml` the same day; missing provenance is a failure (section 8.2);
   - set "disallow tokens" (M-13), then publish the GitHub Release with release immutability on (M-8, M-14).

## 10. Sources (accessed 2026-12-25)

**New in this review**

- npm CLI source, branch `latest` (version 12.2.3): `lib/commands/stage/publish.js`, `lib/commands/publish.js`, `lib/utils/oidc.js`, `workspaces/libnpmpublish/lib/publish.js`, `workspaces/libnpmpack/lib/index.js`. https://github.com/npm/cli/tree/latest
- npm CLI documentation source, `npm-stage`: https://github.com/npm/cli/blob/latest/docs/lib/content/commands/npm-stage.md (rendered: https://docs.npmjs.com/cli/v12/commands/npm-stage)
- GitHub Changelog, 2026-10-02, npm staged publishing now supports creating new packages (re-read): https://github.blog/changelog/2026-10-02-npm-staged-publishing-now-supports-creating-new-packages/
- GitHub REST API, workflows (create a workflow dispatch event, `ref`): https://docs.github.com/en/rest/actions/workflows
- GitHub Docs, manually running a workflow: https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow

**Repository and public read-only endpoints**

- runs 51766449462, 51761857323, 51130736619 and their jobs and check-run annotations;
- the `ci.yml` contents on `main`;
- `git diff origin/main...HEAD -- .github`;
- local `pnpm audit --prod --audit-level high`.

**Added for the final decisions (E-11 to E-17)**

- npm Docs, Staged publishing: https://docs.npmjs.com/staged-publishing ; Trusted publishing: https://docs.npmjs.com/trusted-publishers
- npm CLI source, branch `latest` (12.2.3): `lib/commands/stage/view.js`, `lib/utils/verify-signatures.js`, `lib/trust-cmd.js`, `lib/commands/trust/github.js`, `node_modules/pacote/lib/registry.js`; and `workspaces/libnpmpublish/lib/provenance.js` at `latest` and at tag `v11.21.3`
- GitHub Docs, Managing environments for deployment: https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments
- Sigstore transparency log entry (read for the partial test E-13; its inclusion proof and certificate chain were not verified): https://rekor.sigstore.dev/api/v1/log/entries?logIndex=4424130414 ; npm attestations of `sigstore@5.0.3`: https://registry.npmjs.org/-/npm/v1/attestations/sigstore@5.0.3

All other sources are as listed in the S3 plan, section 17.
