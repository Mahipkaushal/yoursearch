# M5 Step S3 Plan: Release Tooling and Security Readiness

> Status: **plan for review, not implemented.** Audited state: branch `milestone/m5-release` at `8bcd3a8` (M5 S2, accepted; CI run [51761857323](https://github.com/Mahipkaushal/yoursearch/actions/runs/51761857323) green). Written 2026-12-25. This task changed no manifest, lockfile, workflow, repository setting, npm account, or credential, and published nothing.
> **Amended 2026-12-25:** the maintainer approved folding revisions V-1 to V-13 of the [S3 review](./M5_S3_REVIEW_FINDINGS.md) (section 7 there) into this plan. They are edited in place, and section 18 lists each one with the sections it changed. The amendment changes recommendations only: S3 implementation, the npm organization, and the first-publication bootstrap remain **unauthorized**, and the review's open decisions (its section 8) remain open. Full validation of all M5 code through S2 passed on `c3e3f99` (run [51771609195](https://github.com/Mahipkaushal/yoursearch/actions/runs/51771609195)).
> **Amended again 2026-12-25 (amendment 2):** the maintainer's decisions on the review's section 8 are recorded in [TD-31](../TECHNICAL_DECISIONS.md) ("M5 S3 decisions") and the review's section 8.1, and folded in here (section 16.1, section 18). S3 implementation, the npm organization, and the bootstrap **remain unauthorized**.
> **Amended a third time 2026-12-25 (amendment 3):** the maintainer's final decisions on all remaining S3 items are recorded in TD-31 ("M5 S3 final decisions"), the review's section 8.2, and here (section 16.2, section 18). S3 implementation, the npm organization, bootstrap phase A, and the trusted-publisher setup **each remain separately unauthorized**.
> **Implemented 2026-12-25 on the branch, waiting for acceptance:** the maintainer authorized the S3 implementation only. Section 19 records what was built, how it was checked, and what is still open. Sections 1 to 18 keep the plan as approved, so their "not implemented" and "not authorized" remarks describe the state before section 19. The npm organization, bootstrap phase A, and the trusted-publisher setup **remain separately unauthorized**.
> **Updated 2026-12-26 (documentation only):** section 19.8 records a further review of the verifier, the missing TUF rollback protection as a P2 risk, the rule that all seven packages must pass before any single approval, the first staging as a verification-only exercise, and the conditions for closing U-14 and U-15. **Both gates remain open, and nothing has been staged, approved, or published.**
> **Updated again 2026-12-26 (documentation only):** section 19.9 records the provisional candidate for the verifier commit and the trust-anchor fingerprints. The maintainer's acceptance of the pinning procedure and of the TUF rollback risk is pending, and so is the comparison of the fingerprints. U-14 and U-15 remain open, and S3 has not been accepted.
> **Updated a third time 2026-12-26 (documentation, the messages and the approval record of the two release checks, and a third check):** section 19.10 puts the conditions of the first approval into three gates and moves what only an approval can show from U-15 to the new U-16. It also describes `verify-partial.ts`, for an approval that stopped halfway. The changed scripts end the provisional candidate of section 19.9; there is no new one yet. U-14, U-15, and U-16 are open.
> **Updated 2026-12-27:** section 19.11 records strict quarantine of the affected release as the default for an approval request without a clear answer, and what npm's client repeats. Whether it blocks other versions is not decided. Section 19.12 adds the assessment that gate B needs about such requests of other versions, and `check-assessment.ts`. U-14, U-15, and U-16 are open.
> **Updated again 2026-12-27:** the maintainer accepted the implementation of S3 at `a694965`, and enabled private vulnerability reporting (M-1). This closes no gate: U-14, U-15, and U-16 are open, and so is every other decision in sections 19.9 and 19.10. Where the text below says that S3 has not been accepted, it describes the state before ([TD-31](../TECHNICAL_DECISIONS.md), "M5 S3 acceptance").
> **Updated 2026-12-30:** the maintainer decided that, for the first release, a review by an AI tool of another company together with the [cross-check with Sigstore's library](./M5_S3_SIGSTORE_CROSS_CHECK.md) takes the place of the independent review by a person that sections 19.8 and 19.10 ask for. That review has not been done yet. The branch is merged to `main`, M-3 to M-7 and phase A of M-10 are done, and U-12 is answered ([TD-31](../TECHNICAL_DECISIONS.md), "Merge to `main` and repository settings" and "Review of the verifier"). U-14, U-15, and U-16 are open.
> **Updated 2026-12-31:** an [AI tool of another company reviewed](./M5_S3_AI_REVIEW.md) `a694965` and asked for changes. Two were made: the published manifest is compared in every field that decides an installation, and `verify-staged.ts` requires the release workflow that was reviewed with the verifier. The new commit needs a review, so there is still no candidate. Where section 19 describes the comparison of two commits, it now includes `.github/workflows` (`RELEASING.md`, "The verifier clone"). U-14, U-15, and U-16 are open.
> **Updated again 2026-12-31:** a [second review](./M5_S3_AI_REVIEW_2.md), of `0168d9a`, led to two more changes: the checks after an approval require the reviewed release workflow too, and newer prereleases are reported. It did not cover `provenance/verify.ts` in full, so another review is needed, and there is still no candidate. **The maintainer accepted the missing TUF rollback protection as a risk of the first release** (decision 3 of U-15; section 19.8, R-21). U-14, U-15 with its other four decisions, and U-16 are open.
> **Updated a third time 2026-12-31:** a [third review](./M5_S3_AI_REVIEW_3.md), of `cf8a272`, covered `provenance/verify.ts` in full and led to four small changes in the other scripts. They need a review, so there is still no candidate. After that review, only a finding that lets a wrong release pass blocks the first release (maintainer). Where this plan says that nothing else may be "pending" in staging, the scripts check that npm lists exactly one staging, and show its status. U-14, U-15 with four decisions, and U-16 are open.
> **Updated 2027-01-01:** a [fourth review](./M5_S3_AI_REVIEW_4.md), of the changes at `5d5df09`, found nothing that lets a wrong release pass. It led to two rules in the runbook: only exit code 0 is a pass of a verifier script, and only a status whose meaning is known allows an approval. No script changed. **The maintainer confirmed `5d5df0994a6a35699e9f056867c4f5b510a6ce64` as the verifier commit** (decision 1 of U-15; section 19.10). U-14, U-15 with its decisions 2, 4, and 5, and U-16 are open.
> **Updated again 2027-01-01:** the release candidate is `69d336553a2769162a2233d839b820cebf633ec3`. The maintainer accepted the trust files and the pinning procedure, the remaining limits of the verifier (decisions 2 and 5 of U-15), and the rules of the gates, and made M-6 a part of gate A, but not M-4, M-7, and M-9. U-13 is answered: yes. Where sections 9, 14, 19.8, 19.10, and 19.11 call these open, [TD-31](../TECHNICAL_DECISIONS.md) has the current state ("Release candidate and decisions before the tag"). U-14, decision 4 of U-15, and U-16 are open.
> Related: [M5 planning review](./M5_PLANNING_REVIEW.md) (findings C-1 to C-13, N-1 to N-4, G-1 to G-6), [M5 S2 plan](./M5_S2_PLAN.md), [TECHNICAL_DECISIONS TD-19, TD-27, TD-31](../TECHNICAL_DECISIONS.md), [SECURITY_AND_PERFORMANCE](../SECURITY_AND_PERFORMANCE.md).

**Evidence tags.**

- **[Repo]**: checked in this repository, or through GitHub's or npm's public read-only endpoints, on 2026-12-25.
- **[Doc]**: stated in official documentation or source code read on 2026-12-25. The source ID in brackets points to section 17.
- **[Source]**: read in the npm CLI's own source code (branch `latest` of `npm/cli`, version 12.2.3; source IDs [S1] to [S3]). Added by the amendment (V-13).
- **[Inferred]**: follows from documented facts, but no official source states it.
- **[Unresolved]**: not settled by any official source. The step that settles it is named.

The load-bearing [Doc] claims were read twice: once by a research pass, and once directly on the official page (marked "re-read"). These are:

- a trusted publisher needs an existing package;
- staged publishing creates a `0.0.0-stage` placeholder;
- the version requirements;
- the January 2027 token change;
- Changesets v3's peer-dependency change, its tag format, and `--no-git-tag`;
- the `workflow_dispatch` default-branch rule;
- the workflow lockfile.

---

## 1. Summary

S3 adds release tooling, but no release.

1. **Trusted publishing cannot make the first publication.** Every one of the seven packages hits this. A trusted publisher can be configured only for a package that already exists on the registry. **[Doc, re-read]** [N2]: "The package you're configuring must already exist on the npm registry." Since 2026-10-02, `npm stage publish` can create a new package "using a local session or a granular access token, including a stage-only token" [N5]. Trusted publishing can then be configured.
   - So TD-31 D-6 ("trusted publishing from the first release, if technically supported") needs a one-time bootstrap step.
   - The bootstrap needs the separate maintainer authorization that D-6 requires.
   - Recommended bootstrap (S3-D6, amended by V-1): as soon as the org exists, the maintainer stages seven **code-free placeholder** tarballs from their own machine. Each holds a `package.json` and a README only, at the prerelease version `0.0.0-bootstrap.0` under a non-`latest` tag, and is staged with a 2FA login session and no token.
     - Each package is then created, and npm shows only its public `0.0.0-stage` placeholder. This claims the names early, and it surfaces a similarity rejection of `yoursearch` before anything depends on it.
     - On release day, the maintainer configures the trusted publishers and rejects the placeholder stagings. The release workflow then stages `0.1.0` through OIDC, and the maintainer approves it with 2FA, all within 2 days of configuring trust.
   - This needs no token, and no product code is ever staged from a laptop. Every live version is published by CI from the exact bytes that were checked.
2. **npm staged publishing exists and fits this project.** **[Doc, re-read]** [N3]: staging needs no 2FA; approval always does. A trusted publisher always allows `npm stage publish`. Direct `npm publish` is opt-in, and npm recommends "keeping your configurations to staging only" [N1, N7].
   - Recommended (S3-D5): every release is staged by CI and approved by the maintainer on npmjs.com.
   - That makes two deliberate human gates: GitHub's environment approval, then npm's 2FA approval.
   - The publish command passes `--provenance --access public` explicitly (V-2). npm's automatic provenance depends on a registry visibility lookup, and if that lookup fails, npm publishes without provenance after logging the error at verbose level **[Source]** [S2]. With the flag, a missing attestation fails the job instead.
   - Before the npm approval, the signed attestation of each staged package must pass a complete cryptographic verification against the public Sigstore transparency log, which does not depend on npm showing provenance (amendment 3, section 6.7). The verifier does not exist yet: only the digest-binding part has been tried (section 5, item 19), and no staged package may be approved until the verifier is complete and tested.
3. **Changesets cannot produce one `v0.1.0` tag.** In a workspace, the tag format is hardcoded to `pkg@version` [C5, re-read]. `changeset publish` also publishes every non-private package whose current version is not on the registry. Run before `changeset version`, it would publish all seven at `0.0.0` [C1, re-read; C5].
   - Recommended (S3-D2, S3-D3): use Changesets (v3, `@changesets/cli` 3.2.0) for versioning and changelogs only. Never run `changeset publish` or `changeset git-tag`.
   - The maintainer creates the single annotated tag `v0.1.0`. This answers TD-31 open item 3.
4. **The Changesets v3 peer-dependency change removes a 1.0.0 trap.** Under v2, a minor bump of `@yoursearch/runtime-browser` would force a major bump of `@yoursearch/ui`, through its `workspace:^` peer dependency. The `fixed` group would then carry all seven packages to `1.0.0`. v3 changed this: "Peer dependencies now bump packages that depend on them by `patch` instead of `major`" [C4, re-read].
   - S3 must pin v3. A `changeset status --verbose` check (all seven at `0.1.0`) is part of acceptance.
5. **Publish the bytes that were tested.** The release workflow builds once and packs once with pnpm, which converts `workspace:` and `catalog:`. The S2 checks then run on those same tarballs, with their checksums recorded. The publish job installs nothing, checks out nothing, and runs no repository code. It stages those tarballs with the npm CLI.
   - After publication, the registry's `dist.integrity` (sha512) is compared with the recorded tarballs (S3-D4, S3-D10).
6. **A `workflow_dispatch` workflow cannot be run before it is on `main`.** **[Doc, re-read]** [G8]: "To trigger the workflow_dispatch event, your workflow must be in the default branch."
   - `release.yml` therefore cannot be exercised on `milestone/m5-release`.
   - On the branch, its checks are covered by a new CI `packages` job and by unit tests. The first dry-run dispatch happens after the milestone merges to `main` (S7). It is a pipeline check, not release-candidate evidence (section 6.6, amendment 3).
7. **Repository security state.** **[Repo]**, from the public API on 2026-12-25:
   - Private vulnerability reporting is **still disabled** (`{"enabled": false}`), although `SECURITY.md` sends reporters there. This is release blocker C-2.
   - There are no environments, no rulesets, and no tags, and `main` is not protected.
   - All workflow actions are pinned by tag (`@v4`). They emit the Node 20 deprecation warning on every job.
8. **Outstanding engineering items.** None of them blocks the publication tooling. The two decisions needed before the release candidate were made on 2026-12-25 (amendment 2):
   - the 10,000-document corpus against the default budgets (TD-31 open item 5): option B, capacity in index bytes, with the existing corpus run as a diagnostic;
   - the F-5 performance blocker criteria (open item 6): confirmed, functional failures block and performance is reported separately.

   Cumulative build work and per-document memory remain documented limitations for v0.1 (section 12). The worker bundle has **304 gzip bytes** of headroom (21,696 of 22,000, CI annotation on `8bcd3a8`).

## 2. Scope Boundary

| This planning task did | This planning task did not |
| --- | --- |
| Read the manifests, workflows, scripts, `SECURITY.md`, TD-31, SECURITY_AND_PERFORMANCE, and the S2 record at `8bcd3a8` | Change any manifest, lockfile, workflow, or script |
| Queried the npm registry (read-only GETs) and the GitHub public REST API | Create an npm organization or package, or configure a trusted publisher |
| Resolved the commit SHAs of current action releases with `git ls-remote` | Create, request, or store any secret, token, or credential |
| Read official npm, pnpm, Changesets, and GitHub documentation | Run any publish, stage, or trust command |
| Wrote this document | Open a pull request, merge, tag, or change repository settings |

S3 **implementation** (after approval) changes tooling, scripts, workflows, and documentation only (section 8). It still publishes nothing. It creates no credential and changes no setting, and it does not touch the seven package manifests, the package sources, or any budget.

## 3. Current-State Audit

### 3.1 Repository and CI **[Repo]**

| Item | State at `8bcd3a8` |
| --- | --- |
| Branch | `milestone/m5-release`, up to date with origin, clean. `main` is at `166270d` (PR #6) |
| Repository | `Mahipkaushal/yoursearch`, public, owned by a **personal account** (`owner.type: User`). Default branch `main` |
| `main` protection | `protected: false`. No rulesets (`GET /rulesets` returns `[]`) |
| Environments | None (`total_count: 0`) |
| Tags | None (`git ls-remote --tags origin` is empty) |
| Private vulnerability reporting | **Disabled** (`GET /private-vulnerability-reporting` returns `{"enabled": false}`) |
| Actions settings (workflow permissions, allowed actions, fork approval) | Not readable anonymously (401). The maintainer checks them (section 9, M-4) |
| `.github/` | `workflows/ci.yml` and `workflows/ci-matrix.yml` only. No `dependabot.yml`, `CODEOWNERS`, or release workflow |
| `.changeset/` | Absent. `@changesets/cli` is not in `package.json` or the lockfile |
| Toolchain | `packageManager: pnpm@11.29.0`, root `engines.node >=22.18`. Local: Node 24.23.0, npm 11.21.3, pnpm 11.29.0 |
| Last CI | Run 51761857323 (push, `8bcd3a8`): gate, 4 test jobs (Linux and Windows x Node 22, 24), and browsers passed. Determinism comparison skipped (partial tier, TD-27) |

### 3.2 Package manifests and versioning **[Repo]**

| Package | Folder | Version | `private` | `publishConfig.access` | `engines.node` | Internal dependencies |
| --- | --- | --- | --- | --- | --- | --- |
| `yoursearch` | `cli` | 0.0.0 | absent | absent (unscoped) | `>=22.18` | adapters, config, core, indexing (`workspace:*`) |
| `@yoursearch/core` | `core` | 0.0.0 | absent | `public` | none (browser-capable) | none (`minisearch` 7.2.0) |
| `@yoursearch/config` | `config` | 0.0.0 | absent | `public` | `>=22.18` | core |
| `@yoursearch/adapters` | `adapters` | 0.0.0 | absent | `public` | `>=22.18` | core |
| `@yoursearch/indexing` | `indexing` | 0.0.0 | absent | `public` | `>=22.18` | config, core (adapters as dev) |
| `@yoursearch/runtime-browser` | `runtime-browser` | 0.0.0 | absent | `public` | none | core (indexing as dev) |
| `@yoursearch/ui` | `ui` | 0.0.0 | absent | `public` | none | core. **Peer** `@yoursearch/runtime-browser: workspace:^`; peer `react ^18.3 \|\| ^19` (optional) |

- Every manifest has `repository.url` `git+https://github.com/Mahipkaushal/yoursearch.git` with the correct `directory`, `license: MIT`, `homepage`, and `bugs`. Every `files` list names `CHANGELOG.md` (S2-D13), and no package has one yet.
- The private workspace packages (root, examples, benchmarks, `packages/ui/e2e/react-18`) keep `private: true`.
- Versioning today: hand-set lockstep `0.0.0`. A test asserts lockstep. `scripts/generate-versions.ts` writes `RUNTIME` and both `VERSION` constants from the manifests during `pnpm build`, and tests fail on drift.
- There is no versioning tool, changelog, or tag.

### 3.3 Workflow audit **[Repo]**

| Check | `ci.yml` | `ci-matrix.yml` | Finding |
| --- | --- | --- | --- |
| Triggers | `push` (`main`, `milestone/**`), `pull_request`, `workflow_dispatch` (`full` input) | `workflow_call` only | Good: no `pull_request_target`, `workflow_run`, or `issue_comment` |
| Workflow `permissions` | `contents: read` | `contents: read` | Good: least privilege at workflow level |
| Job `permissions` | gate: `contents: read`, `pull-requests: read` | inherited | Good. Make them explicit per job when editing (S3-D11) |
| Action references | none | `actions/checkout@v4`, `pnpm/action-setup@v4`, `actions/setup-node@v4`, `actions/upload-artifact@v4`, `actions/cache@v4`, `actions/download-artifact@v4` | **Tag-pinned, not SHA-pinned** (S2 finding A-10, review C-11). CI annotation on `8bcd3a8`: "Node.js 20 is deprecated ... actions/checkout@v4, actions/setup-node@v4, actions/upload-artifact@v4, pnpm/action-setup@v4" |
| `persist-credentials: false` | n/a (no checkout) | on every checkout | Good |
| Shell injection | inputs passed through `env:`; `inputs.full` is boolean | matrix values only | Good: no untrusted `${{ }}` inside `run:` |
| Caches | none | `setup-node` `cache: pnpm`; Playwright browsers cached by version | Acceptable for validation. Must not appear in any release job (section 7) |
| `timeout-minutes` | none | `browsers` only (30) | Add to every job (default is 360 minutes) |
| Secrets | `github.token` for `gh api` only | none | Good |
| Licence check | - | **not run** | `pnpm check-licenses` exists since S2. CI wiring is S3 (TD-31) |
| Package check | - | **not run** | `pnpm build:publish && pnpm check-packages` exists since S2; CI wiring is listed as S4 there. Proposed to move into S3 (S3-D12) |
| `pnpm audit` | - | not run | Review C-5: release workflow only |

### 3.4 Validation scripts **[Repo]**

| Script | What it does | Network | CI today |
| --- | --- | --- | --- |
| `pnpm run verify` | format check, lint (type-aware), typecheck, `check-deps`, Vitest | no | yes (as separate steps) |
| `pnpm bundle-size` | builds the runtime and ui bundles and gates the M3 budgets (gzip 9) | no | Linux Node 24 job |
| `pnpm test:e2e` | four Playwright suites in Chromium, Firefox, and WebKit | no | `browsers` job |
| `pnpm build:publish` (`scripts/build-publish.ts`) | deletes the seven `dist` folders, then does a map-free `tsc -b` plus the bundles with `--check` | no | no |
| `pnpm check-packages` (`scripts/check-packages.ts`) | `pnpm pack` of the seven packages into a temporary folder. Exact file lists, manifest rules (lockstep, exact internal dependencies, `^` internal peers, no `workspace:`/`catalog:`, `publishConfig.access`, repository metadata). Then an independent `npm install --ignore-scripts --before=<7 days>` of each tarball closure, imports, `tsc` (`nodenext`, `bundler`), and a CLI run. **Tarballs are deleted afterwards** | yes (installs third-party dependencies). `--contents-only` needs none | no |
| `pnpm check-licenses` (`scripts/check-licenses.ts`) | `pnpm licenses list --prod --json` for the seven packages, against the TD-31 allowlist. 119 production dependencies passed in S2 | no (reads the store) | no |
| `scripts/generate-versions.ts` | writes the three version modules from the manifests | no | via `pnpm build` |
| Tests | `scripts/test/check-licenses.test.ts`, `check-packages.test.ts`, `readme-links.test.ts` | no | yes |

For S3, `check-packages` needs two small additions: keep the tarballs it checked (`--out <dir>`), and check tarballs that already exist (`--from <dir>`). With those, the published bytes are provably the checked bytes (section 6.6).

### 3.5 `SECURITY.md` and reporting **[Repo]**

- It says "no published releases yet" and has no supported-versions table (review C-3). It sends reporters to "Security tab -> Report a vulnerability", which does not work while private reporting is disabled (C-2).
- It names two by-design points (static indexes are public; TS/JS configuration runs as code), and says not to build untrusted PRs in privileged jobs. The release design below follows that rule: no repository code runs in the job that holds the OIDC permission.

### 3.6 TD-31 open items relevant to S3

| Open item | State before S3 | After this plan |
| --- | --- | --- |
| 1. npm namespace ownership | All names 404 on 2026-12-23. Scope ownership cannot be checked anonymously | Re-checked 2026-12-25: still 404 (section 3.7). Ownership is still unverifiable without the org (S3-D7, M-3) |
| 2. Trusted publishing for a first publication | Assumption: not possible | **Answered [Doc]:** not possible. Bootstrap needed (S3-D6). pnpm 11 supports OIDC natively, but npm CLI publishing is recommended anyway (S3-D4) |
| 3. One tag per release with Changesets | Assumption: `--no-git-tag` | **Answered [Doc]:** `changeset publish --no-git-tag` skips all tags. Better still, never run `changeset publish`; tag `v0.1.0` by hand (S3-D3) |
| 5. 10,000-document corpus over the default budgets | Open, for S6 | **Decided** (amendment 2): option B, section 12 |
| 6. F-5 performance blocker criteria | Not confirmed | **Confirmed** (amendment 2), section 12 |

### 3.7 npm registry state **[Repo]** (anonymous GETs, 2026-12-25)

| Query | Result |
| --- | --- |
| `yoursearch`, `@yoursearch/core`, `config`, `adapters`, `indexing`, `runtime-browser`, `ui` | 404 each |
| Confusable or fallback names `your-search`, `your_search`, `your.search`, `yoursearchjs`, `yoursearch-cli`, `@yoursearch/cli` | 404 each |
| Registry search `yoursearch` | 4 unrelated results (`hain-plugin-amzn`, `ngm-live-search`, `streams2mongo`, `hain-plugin-buzzpics`) |
| `@changesets/cli` latest | 3.2.0, published 2026-12-11 (14 days old, passes the 7-day rule), MIT, no `scripts` |
| `npm` latest | 12.2.3, `engines.node ^22.22.2 \|\| ^24.15.0 \|\| >=26.0.0` |

## 4. Research Findings

### 4.1 npm namespace, trusted publishing, and first publication

| # | Question | Answer | Evidence |
| --- | --- | --- | --- |
| 1 | How to verify ownership and availability of `yoursearch` and `@yoursearch`? | A scope is a user name or an organization name. "Your organization name will also be your organization scope". The free org plan covers "Unlimited public packages". A 404 from `npm view <name>` means no package exists. It does not prove a scope is free or that an unscoped name will be accepted. The only conclusive check of the scope is creating the org. For the unscoped name, the only check is creating the package (a first publish or a staged placeholder) | [Doc] [N13]; [Repo] 404s; [Inferred] creating the org reserves the scope; [Unresolved] whether a same-named *user* blocks the org name (the docs are silent) |
| 2 | Can the seven names be registered under the intended account? | The scoped six: yes, once the maintainer owns `@yoursearch` (org created by the maintainer's account, 2FA). Unscoped `yoursearch`: there is no reservation mechanism except creating the package. New unscoped names must not be "spelled in a similar way to another package name" [N14]; npm's published rule (2017) rejects names "identical without punctuation". No such name exists today (section 3.7) | [Doc] [N13, N14]; [Inferred] the similarity check runs at creation time, not in `--dry-run`; [Unresolved] until the bootstrap stage (M-10) |
| 3 | How is trusted publishing configured? | Package settings, Trusted publishing (or `npm trust github <pkg> --file <workflow.yml> --repo <owner/repo> --env <env> --allow-stage-publish`, npm >= 11.15.0; the command fails without at least one `--allow-*` flag **[Source]** [S4]). Fields: organization or user, repository, workflow filename (file name only, with `.yml`), optional environment, allowed actions. "All fields are case-sensitive and must be exact." "`npm stage publish` is always allowed"; direct `npm publish` is opt-in | [Doc] [N1, N2, N7] |
| 4 | Must the package exist first? | **Yes.** "The package you're configuring must already exist on the npm registry." No "pending publisher" feature is documented | [Doc, re-read] [N2] |
| 5 | Is an initial manual publication necessary? | A package must be created outside OIDC. The documented paths: `npm stage publish` "using a local session or a granular access token, including a stage-only token" (since 2026-10-02), or an interactive `npm publish` with 2FA. Changesets' own guide: "you need to first manually publish the package locally, and then update its settings for trusted publishing" | [Doc] [N5, C3, re-read] |
| 6 | Does trusted publishing expire? | "A newly created trusted publisher configuration must complete its first successful publish within 2 days." It is not documented whether a *staged* publish or only its *approval* counts. Plan (V-4): configure trust on release day, after the dry run, and finish the stage run **and** the approval within 2 days | [Doc] [N1, N6]; [Unresolved] what counts as the first successful publish |
| 7 | Node and npm versions | Trusted publishing: "npm CLI version 11.5.1 or later and Node version 22.14.0 or higher". Staged publishing and `npm trust`: npm >= 11.15.0 | [Doc, re-read] [N1, N3, N2] |
| 8 | Runner and workflow requirements | GitHub-hosted runners only ("Self-hosted runners are not currently supported"). `id-token: write`. The workflow lives in `.github/workflows/` of the same repository. `package.json` `repository.url` must match the repository. For a reusable workflow, the **calling** workflow's file name is validated, and both need `id-token: write`. `pull_request_target` and `issue_comment` runs are rejected | [Doc, re-read] [N1, N6] |
| 9 | Provenance | "npm automatically generates and publishes provenance attestations ... you don't need to add the `--provenance` flag". Not supported from private repositories (this one is public). Skipped if `provenance-file` is set. **Amended (V-13):** in the npm source, the automatic enablement needs GitHub Actions with `repository_visibility === 'public'` **and** `libaccess.getVisibility(<package>)` reporting the package as public. Any error in that block is logged at verbose level ("Failed to set provenance") and the publish continues without provenance. With an explicit `--provenance`, npm generates it or fails, and a new or non-public package needs `access: public`. Staged and direct publishes share this path, so the client attaches provenance to a staged OIDC publish exactly as to a direct one. Hence V-2: the publish command passes `--provenance --access public` | [Doc, re-read] [N1, N11]; **[Source]** [S1, S2, S3]; [Unresolved] only whether the registry keeps a staged version's provenance through approval (U-1). **Added (amendment 3):** `npm audit signatures` fails on an invalid attestation but only counts the ones present, so it does **not** fail when provenance is missing, and it does not compare the signer with an expected repository or workflow **[Source]** [S5] |
| 10 | Can tokens be disallowed afterwards? | Yes: per package, "Require two-factor authentication and disallow tokens" (recommended); "trusted publishers will continue to work" | [Doc] [N1, N15] |
| 11 | Scoped access | The guide says scoped packages default to private visibility unless `--access public`. The v12 `npm publish` reference says `access` defaults to public for new packages. The docs conflict; the six manifests already set `publishConfig.access: public`, and the publish command also passes `--access public` | [Doc] [N11, N12] |
| 12 | Tokens and 2FA | Publishing needs 2FA or a granular token with bypass-2FA. Classic tokens were removed in November 2025; write tokens last 90 days at most. "The ability to publish new package versions directly with a granular access token will be removed in January 2027." Stage-only tokens remain | [Doc, re-read] [N9, N10, N16] |

### 4.2 Staged publishing **[Doc]** [N3, N4, N5, N8]

- "Staged publishing adds an approval step before packages go live on the npm registry." `npm stage publish` needs no 2FA. `npm stage approve <id>`, `npm stage reject <id>` ("permanently remove the staged package"), and approval on npmjs.com need 2FA. Approval waits until malware scanning finishes.
- First publication: "When you stage a package that does not yet exist, npm publishes a placeholder version of the package with the version `0.0.0-stage`." "This placeholder version is publicly available"; the staged contents are not, until approved (re-read). The package then exists, and "After package creation, you can manage its settings and configure trusted publishing" [N5].
- A rejected version can be staged again ("you must first reject the existing staged package using npm stage reject and then re-stage it") [N4].
- **Added (V-13):** "Staged packages share the same semver version unique index as published packages: you cannot publish a version that already exists as a staged version for that package." "You can stage multiple versions of the same package." "You can still publish packages normally while you have staged packages pending." A session token "Can stage", and `npm publish` with a session prompts for 2FA [N4]. This is why the bootstrap stages a dedicated placeholder version, not `0.1.0` (V-1).
- **Added (V-13):** `npm stage publish` is `class StagePublish extends Publish`, with the same parameters and usage (`<package-spec>`). The shared code accepts a tarball path ("you can publish name@version, ./foo.tgz, etc"), and the documentation says it "has parity with `npm publish`". **[Source]** [S1]; [N4]. For a tarball, npm reads the manifest from the tarball, computes `dist.integrity` from the tarball bytes, and runs no lifecycle scripts ("only run scripts for directory type publishes") **[Source]** [S1, S3].
- OIDC tokens can run `npm stage publish` and `npm publish`, not the other stage subcommands [N4].
- Batch approval: "up to one version per package", one 2FA confirmation. It is "rolling out gradually" [N8]. Without it, the maintainer approves seven versions one by one.
- **[Unresolved]** how long an unapproved staged version lasts. Also undocumented: whether the placeholder stays after the bootstrap stagings are rejected, and which dist-tag it holds (U-3). The bootstrap order of section 6.9 (configure trust before rejecting) does not depend on the answer.

### 4.3 pnpm

- pnpm 11 publishes natively: "pnpm publish now works without the npm CLI" (v11.0.0). OIDC fixes followed in 11.0.7 and 11.1.3, and a `--provenance` fix in 11.0.9 [P2]. The current docs (12.x) say "Under trusted publishing, pnpm attaches provenance ... on its own" [P1, re-read]. They also say: "Use --loglevel=debug to see why a trusted publishing attempt fell back to your configured credentials."
- `pnpm pack` and `pnpm publish` replace `workspace:*` with the exact version and `workspace:^` with `^<version>`, and remove `catalog:` [P3]. **[Repo]** `check-packages` already asserts this on packed manifests.
- **Conclusion:** `pnpm publish` with OIDC is supported, so the proposed pnpm approach is technically viable. **[Inferred]** Whether pnpm 11.x (rather than 12.x) attaches provenance automatically is not stated. Section 6.7 still recommends packing with pnpm and publishing the packed tarballs with the npm CLI. That way the published bytes are the checked bytes, and the npm CLI is the reference implementation of trusted and staged publishing.

### 4.4 Changesets (v3; `@changesets/cli` 3.2.0) **[Doc]** [C1 to C7]

| Topic | Finding |
| --- | --- |
| Versioning mode | Independent by default. `fixed`: "all packages in the group will be version-bumped and published together even when there are no changes done to some of the member packages". `linked` does not guarantee equal versions. **`fixed` matches TD-19 and TD-31 D-5** |
| `version` | Consumes changesets, bumps versions and internal ranges, and writes the per-package `CHANGELOG.md`. Since v3 it exits 1 without changesets (`--allow-no-changes` since 3.2.0) |
| Internal dependencies | Bare `workspace:*`, `workspace:^`, and `workspace:~` are **never rewritten** by `version` (source `version-package.ts`). pnpm converts them at pack time. Dependents are bumped when a release leaves their range |
| Peers | v3.0.0 (#2090): peer dependents are bumped by `patch`, not `major` (re-read). The 1.0.0 trap exists only in v2 (section 1, item 4) |
| `publish` | Publishes every non-private package whose local version is not on the registry. A never-published package goes out **at its current version, with or without a changeset**. "it's possible to accidentally publish a new package that has not been versioned before" (re-read). It runs `pnpm publish --access <a> --tag <t> --no-git-checks` and never passes `--provenance` |
| Tags | `publish` creates annotated tags `pkg@version` in workspaces and `vX.Y.Z` only at a single-package root (hardcoded, `gitTags.ts`, re-read). It does not push them. `--no-git-tag` (since 2.19.0) disables them. `tag` was renamed `git-tag` in v3: same tags, no publish |
| Single `v0.1.0` tag | **Not supported natively.** Create it by hand |
| Private packages | Never published. `privatePackages` defaults to `{ version: false, tag: false }` in v3 |
| Accidental publication | Prevention: `private: true` on non-published packages, which is in place; `ignore` is "for temporary use only". `changeset publish-plan` (experimental JSON) lists what would publish |
| Prereleases | "Prereleases are very complicated!" A new package published in pre mode still gets `latest` (this statement is from the Changesets guide, not from npm; npm itself requires an explicit `--tag` for a prerelease version [N4]; V-9). Pre mode on `main` blocks stable releases until `pre exit` |
| Changelog | The default `@changesets/cli/changelog` (changelog-git) needs no network or token. `@changesets/changelog-github` needs a `GITHUB_TOKEN` |
| `changesets/action` | Opens a "Version Packages" PR and can publish. Needs `contents: write`, `pull-requests: write`, and `id-token: write` for OIDC. Its combined mode publishes whenever no changesets are pending. Not needed when versioning is local (D-5) |
| Staged publishing | v3.1.0 added `--stage`. The automating guide still says staged publishing does not work with Changesets: the docs are inconsistent. Not relied on (S3-D2) |
| Package facts | 3.2.0, 2026-12-11, MIT, engines node `^22.11 \|\| ^24 \|\| >=26`, pnpm `>=10.0.0`, no install script on the package itself. **[Unresolved]** its transitive dependencies are reviewed at installation (admission policy, D-12) |

**Coordinated first release without accidental publication.**

- Never run `changeset publish`.
- Publish only the seven tarballs named by the `PUBLISHED` list in `scripts/check-packages.ts`, which the release workflow builds and checks.
- A preflight check refuses any version other than the tag's.
- The first release uses one `minor` changeset. With `fixed`, it moves all seven from `0.0.0` to `0.1.0`. `changeset status --verbose` must show exactly seven packages at `0.1.0` before the version commit.

### 4.5 GitHub Actions and repository security **[Doc]** [G1 to G17]

| Topic | Finding |
| --- | --- |
| SHA pinning | "Pin references to actions to a commit SHA". Dependabot updates a version comment on the same line. Since 2025-08-15, the "Allow actions" policy has a checkbox, "Require actions to be pinned to a full-length commit SHA": "any workflow that attempts to use an action that isn't pinned will fail". Path: Settings > Actions > General > Actions permissions. [Inferred] available on personal repositories (it is on the repository page; no doc says "personal") |
| Workflow lockfiles | Generally available (2026-10-28): `.github/workflows/actions.lock`, "generated by gh actions-lock, a GitHub CLI extension, and should never be edited by hand" (re-read). It "supersedes SHA pinning" where adopted. Calls to reusable workflows are not locked. [Inferred] availability for personal accounts |
| `GITHUB_TOKEN` | New personal repositories default to read-only, and workflows "are not allowed to create or approve pull requests". "If you specify the access for any of these permissions, all of those that are not specified are set to `none`." |
| OIDC | "Without `id-token: write`, the OIDC JWT ID token cannot be requested." With an environment, the subject is `repo:OWNER/REPO:environment:NAME`. Claims include `environment`, `ref`, `workflow_ref`, `job_workflow_ref` |
| Environments | Free plan: environments, required reviewers, and wait timers for **public** repositories. Up to 6 reviewers, and one approval is enough. **Prevent self-review**: "users who initiate a deployment cannot approve the deployment job". For a sole maintainer this must stay **off**. Deployment rules: "Selected branches and tags", including tag patterns such as `v*`, matched against `GITHUB_REF` (wildcards do not match `/`). "Allow administrators to bypass configured protection rules" can be deselected |
| Fork PRs | With `pull_request`, the token is read-only and no secrets are passed. `pull_request_target` runs in the base context; since 2025-12-08 the workflow and checkout come from the default branch; since 2026-12-02 it is **blocked by default** in public repositories. Fork approval: Settings > Actions > General > "Approval for running fork pull request workflows from contributors" (default: first-time contributors) |
| Caches | Runs restore caches of their branch or the default branch. Since 2026-06-26, untrusted triggers get read-only access to the default-branch cache. Since 2026-09-10, `cache-mode` (`read`, `write`, `write-only`, `none`) can be set per workflow or job (changelog search results only). Risk: "a malicious cache that a later, more privileged workflow restores and trusts" |
| `workflow_dispatch` | Must exist on the default branch to be triggered (re-read). It can then run on another ref, such as a tag |
| Private vulnerability reporting | Settings > Security and quality > Advanced Security > Private vulnerability reporting > Enable (owners of public repositories) |
| Rulesets | Tag rulesets replaced tag protection rules (migrated 2024-08-30). Rules: restrict creations, updates, deletions; block force pushes; bypass list. Branch rulesets: require a PR, required status checks, block force pushes. [Inferred] free on public personal repositories (the doc note was seen only in a search snippet) |
| Dependabot | `package-ecosystem: "github-actions"`, `directory: "/"`. It updates SHA pins and their same-line version comments. `groups`; `cooldown` (`default-days` only for GitHub Actions). pnpm v7 to v12 are supported through the `npm` ecosystem |
| Dependency review | Available for all public repositories once the dependency graph is enabled |
| Artifact attestations | `actions/attest` (needs `id-token: write`, `attestations: write`). Redundant for npm packages with npm provenance |
| Immutable releases | Generally available 2025-10-28: once a release is published, its assets and Git tag cannot be changed. Settings > General > Releases > "Enable release immutability" (applies to future releases) |
| `persist-credentials` | Default true. Since checkout v6 the credentials live under `$RUNNER_TEMP`. [Inferred] keep `false` where nothing is pushed (already the case) |

## 5. Verified Facts versus Assumptions

**Verified.**

1. The seven names and six confusable names are unpublished today. [Repo]
2. A trusted publisher requires an existing package; OIDC cannot create a package. [Doc]
3. A staged first publication creates the package with a public `0.0.0-stage` placeholder; trusted publishing can be configured afterwards. [Doc]
4. Staged publishing: no 2FA to stage, 2FA to approve or reject; a rejected version can be re-staged. [Doc]
5. A new trusted publisher config expires if it has no successful publish within 2 days. [Doc]
6. Version floors: npm >= 11.5.1 (trusted publishing), >= 11.15.0 (staging, `npm trust`); Node >= 22.14.0; GitHub-hosted runners. [Doc]
7. Trusted publishing generates provenance automatically from public repositories. [Doc]
8. Direct granular-token publishing ends in January 2027. [Doc]
9. pnpm 11 publishes natively with OIDC support. [Doc]
10. Changesets v3: `fixed` semantics; `publish` publishes any unpublished non-private version; per-package tags only, `--no-git-tag` to disable; peers bump by patch; bare `workspace:` ranges are not rewritten. [Doc]
11. `workflow_dispatch` needs the workflow on the default branch. [Doc]
12. Environment reviewers, tag deployment rules, admin-bypass opt-out, and Prevent self-review behave as in section 4.5. [Doc]
13. Private vulnerability reporting is disabled. There are no environments, rulesets, or tags, and `main` is unprotected. [Repo]
14. The action releases and SHAs in section 7.1 are current and at least 7 days old, and they run on node24. [Repo] (resolved from each action's repository)
15. `npm stage publish` accepts a tarball path, shares `npm publish`'s OIDC and provenance code, computes `dist.integrity` from the tarball bytes, and runs no scripts for a tarball. Automatic provenance depends on a visibility lookup and degrades silently; an explicit `--provenance` fails instead. [Source] (amendment, V-13)
16. A staged version occupies the version index: the same version cannot be published while it is staged. [Doc] (amendment, V-13)
17. Full validation of all M5 code through S2 passed on `c3e3f99` (run 51771609195: six test jobs, browsers, cross-platform determinism). [Repo] (amendment)
18. npm logs each provenance attestation in the public Sigstore transparency log (Rekor) when it signs, before it uploads the package, and prints the log index. The entry holds the signature, the signing certificate, and a SHA-256 **hash** of the statement, not the statement. The certificate carries the repository, workflow file, ref, commit, and run; they count only once the certificate itself is verified. [Source] [S6], [Repo] (amendment 3)
19. **Partial evidence of digest binding; not provenance verification.** The statement has a fixed layout, so it can be rebuilt from the tarball and the certificate values, and its hash and signature compared with the log entry. Tried on 2026-12-25 with one **published** public package, `sigstore@5.0.3` (log index 4424130414): the hash and the signature matched, and changing one bit of the tarball broke both. The experiment did **not** verify the log's inclusion proof, the certificate chain, or the issuer and identity against an expected repository, workflow, tag, and commit: it only read those values from the entry. It used no staged package. The statement code of npm 11.21.3 (bundled with Node 24.23.0 and 24.24.0) is identical to that of 12.2.3. [Repo] (amendment 3)
20. GitHub creates an environment that a workflow names if it does not exist, and "the newly created environment will not have any protection rules or secrets configured". [Doc] [G7] (amendment 3)
21. npm batch approval is not atomic: "Batch actions are independent. If one version fails, other versions can still succeed." [Doc] [N3] (amendment 3)
22. `npm publish --dry-run` and `npm stage publish --dry-run` stop before provenance is generated and before anything is uploaded. [Source] [S1] (amendment 3)

**Inferred** (reasonable, not stated officially).

1. Creating the npm org `yoursearch` reserves `@yoursearch`.
2. The similarity check for `yoursearch` runs only at package creation.
3. The SHA-pin enforcement setting, tag rulesets, and an owner bypass work on a personal public repository.
4. A job with only `id-token: write` can download artifacts of its own run (the artifact service uses the runner's runtime token, not `GITHUB_TOKEN`). The dry-run rehearsal job checks this (section 6.6).
5. Approving a deployment yourself is allowed when Prevent self-review is off.
6. For a tarball spec, `pacote` returns the local file byte for byte. The post-publication `dist.integrity` comparison detects any difference (section 6.8).
7. The pin-enforcement setting accepts the local reusable workflow call `./.github/workflows/ci-matrix.yml`. Checked by a short trial of the setting (V-11, amendment 3): GitHub documents that "Reusable workflows can still be referenced by tag" [G2], but says nothing about local calls.
8. A dispatched run uses the workflow file of the **selected** branch or tag, not that of the default branch (review sections 2.1 and 5.5). The GitHub pages read do not state it. The design assumes it, which is the safe assumption (section 6.10). (amendment 3)

**Unresolved:** see section 14 (U-1 to U-16).

## 6. Proposed Architecture

### 6.1 Overview

```text
 once, after the org exists (maintainer, local, 2FA session, no token):
   stage seven code-free placeholders 0.0.0-bootstrap.0 (tag "bootstrap") -> packages created; npm logout

 feature / milestone branch ---PR---> main        (CI: ci.yml -> ci-matrix.yml, read-only, no secrets)
                                       |
 release/v0.1.0 branch (local):        |
   changeset version + generate-versions ---PR---> main   (CI as above, plus release preflight)
                                       |
 merge freeze on main until the tag is pushed
 maintainer: full CI dispatch on the release commit (TD-27, IST morning)
 maintainer: release.yml dispatch, mode=dry-run, on main   (verify + rehearsal, no environment)
   both green on that commit = the release candidate
 maintainer: annotated tag v0.1.0 on that commit, push      (tag ruleset: owner only)
 release day (first release only): confirm the npm-publish environment protections,
   npm trust x7 (stage only), reject placeholder stagings,
   confirm npm stage list is empty                          (2-day window starts)
 maintainer: release.yml dispatch, mode=stage, ref=v0.1.0
    verify (contents: read, actions: read; no secrets, no cache)
      -> packs, checks, records SHA-256 and sha512 of seven tarballs (job outputs, log, job summary,
         and artifact), uploads them
    node lanes (Node 22.18.0, Node 26): CLI install from those tarballs
    publish (environment npm-publish: maintainer approval; id-token: write only;
             no checkout, no install, no cache)
      -> checks the tarballs against verify's job outputs
      -> npm stage publish --provenance --access public, seven named tarballs
 maintainer: local verify-staged script (sha512 of each staged tarball vs the recorded values;
             complete attestation verification: inclusion proof, signature, certificate chain,
             issuer, workflow identity, tag, commit, digest); blocked until that verifier is tested
 maintainer: only after all seven passed: approve each package on npm with 2FA
             (separate operations, not atomic; versions go live)
 maintainer: local verify-published script, from the pinned verifier clone (section 19.7): MANDATORY,
             all seven on npm are the approved stagings, with valid provenance; npm logout
 maintainer: release-verify.yml dispatch (version, release commit, release run id) (installation check only; read-only)
 maintainer: GitHub Release from tag v0.1.0
```

### 6.2 Versioning and changelogs (S3-D1)

`.changeset/config.json` (sketch):

```json
{
  "$schema": "https://unpkg.com/@changesets/config@<installed>/schema.json",
  "changelog": "@changesets/cli/changelog",
  "commit": false,
  "fixed": [
    [
      "yoursearch",
      "@yoursearch/core",
      "@yoursearch/config",
      "@yoursearch/adapters",
      "@yoursearch/indexing",
      "@yoursearch/runtime-browser",
      "@yoursearch/ui"
    ]
  ],
  "linked": [],
  "access": "public",
  "baseBranch": "main",
  "updateInternalDependencies": "patch",
  "privatePackages": { "version": false, "tag": false },
  "ignore": []
}
```

- `$schema`: the implementation checks how v3 exposes its schema, and points at the installed copy rather than a CDN if possible.
- Root scripts:
  - `changeset`;
  - `version-packages`: `changeset version`, then `node scripts/generate-versions.ts`, then Prettier on the generated changelogs.
- `changeset version` edits only manifests and changelogs. The version modules must follow, and existing tests enforce that.
- **[Inferred]** `pnpm-lock.yaml` does not change on a version bump: workspace links are recorded as `link:` with `workspace:` specifiers. The implementation verifies this with `pnpm install --frozen-lockfile` after a trial `changeset version` in a throwaway clone.
- A test asserts that the config's `fixed` group equals `PUBLISHED_DIRS` / `PUBLISHED_PACKAGES`, so the lists cannot diverge.

### 6.3 Tagging (S3-D3)

- One annotated tag per release, `v<version>`, created by the maintainer on the merged release commit on `main` (`git tag -a v0.1.0 -m "v0.1.0"`, then `git push origin v0.1.0`).
- There are no per-package tags: `changeset publish` and `changeset git-tag` are never run.
- A tag ruleset restricts creating, updating, and deleting `v*` tags to the owner (M-6). The environment accepts only `v*` tag refs (M-5). **[Inferred]** that the owner bypass works on a personal repository (U-7).
- The control that binds the tag, the lockstep version, and the full-run SHA is the preflight (section 6.6), not the person creating the tag. Signing the tag (`git tag -s`) is optional.
- **Retag rule (amendment 3, maintainer decision).** The first real OIDC run happens on the tag, so a workflow fix may need a new commit.
  - The tag may be deleted and recreated **only while all three hold**: no package is live at the tag's version, every staged version of it has been rejected, and no GitHub Release exists for the tag.
  - "Live" refers to the version being released. npm's public `0.0.0-stage` placeholders (section 6.9) and earlier releases do not count; otherwise the rule could never apply after phase A.
  - The corrected commit repeats the full CI tier and the release preflight. The preflight runs in a `dry-run` dispatch, which the release-candidate definition (section 6.6) requires on that commit anyway.
  - Once anything is live at that version, the tag never moves. Fix forward with a new version.
- After the release is live, the GitHub Release is created from the tag with release immutability enabled (M-8), so the tag can no longer move.

### 6.4 Workflow 1: pull-request and push validation (`ci.yml`, `ci-matrix.yml`)

The TD-27 tiers, the gate job, and the check names stay unchanged. Changes:

1. **SHA pins** at the current majors with version comments (section 7.1), for example `uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1`. The major-version upgrades are reviewed against each action's release notes during implementation (risk R-8). In particular, the artifact actions (v4 to v7 and v8) must keep the determinism job's `pattern` and `merge-multiple` download working (V-11).
2. **Explicit job permissions**: `contents: read` on every job, and the gate keeps `pull-requests: read`.
3. **`timeout-minutes`** on every job: test 45, browsers 30 (unchanged), determinism 15, gate 5, packages 30. The implementation calibrates these from recent run durations.
4. **Licence check**: a `pnpm check-licenses` step in the Linux Node 24 test job (both tiers; no network).
5. **New job `packages (ubuntu-latest, Node 24)`** in both tiers: frozen install, `pnpm build:publish`, then `node scripts/check-packages.ts --contents-only` (exact file lists and manifest rules; no registry access). **Amendment 2 (maintainer decision, S3-D12):** the full consumer installation runs only in release validation (`release.yml` verify and node-lanes), not on PRs and pushes. The job gets its own runner because `build:publish` deletes the development `dist` folders. If branch protection is configured, the check `validate / packages (ubuntu-latest, Node 24)` can be required.
6. **Release preflight on version PRs**: on branches named `release/*`, a step runs `node scripts/release-preflight.ts --no-tag`, which checks lockstep, changelog entries, no pre mode, and no pending changesets.
7. **Fork PRs**: `pull_request` only, with no secrets and a read-only token. `pull_request_target` is never used. Caches stay restore-only from the default branch for untrusted runs (GitHub's behaviour). No job publishes, and no job has `id-token`.

### 6.5 Workflow 2: the version PR (local procedure; S3-D1, TD-31 D-5)

TD-31 D-5 decided that versioning is done locally. No bot or workflow opens version PRs, and `changesets/action` is not used. That avoids `contents: write`, `pull-requests: write`, and "Allow GitHub Actions to create and approve pull requests". The procedure goes into `RELEASING.md`:

1. `git switch -c release/v0.1.0 main`.
2. `pnpm changeset`: one `minor` changeset with the release summary. For the first release, the fixed group takes all seven packages from `0.0.0` to `0.1.0`.
3. `pnpm changeset status --verbose`: exactly seven packages at `0.1.0`, nothing else.
4. `pnpm version-packages`, then `pnpm install --frozen-lockfile` (no lockfile change) and `pnpm run verify`.
5. Commit `chore(release): v0.1.0` (manifests, seven `CHANGELOG.md` files, version modules, consumed changeset). Push and open a PR to `main`. CI runs the partial tier plus the preflight.
6. The maintainer merges.
7. **Merge freeze (amendment 3):** nothing else merges to `main` until the tag is pushed. Another merge would move `main` past the commit that the full CI run and the dry run must validate.

A version PR cannot publish anything. It runs the same read-only CI as any PR.

### 6.6 Workflow 3: release-candidate validation (`release.yml`, job `verify`, plus rehearsal)

`release.yml` is triggered by `workflow_dispatch` only, with one input `mode` (choice: `dry-run` default, `stage`). Workflow-level `permissions: {}`. `concurrency: { group: release, cancel-in-progress: false }`.

**Job `verify`** (all modes). `permissions: { contents: read, actions: read }`. No environment, no secrets, no cache. `timeout-minutes: 60`. Steps:

1. Checkout at the dispatched ref, `fetch-depth: 0`, `persist-credentials: false`.
2. pnpm (pinned action, version from `packageManager`). Node 24 exact via `setup-node` with no `cache` and `package-manager-cache: false`.
3. `pnpm install --frozen-lockfile`.
4. `node scripts/release-preflight.ts` (new; values passed through `env`, never interpolated into shell). In `stage` mode:
   - the ref is a tag (`GITHUB_REF_TYPE == tag`), named `v<version>`;
   - the tag's commit is an ancestor of `origin/main`;
   - all seven manifests are at that version (lockstep);
   - each `CHANGELOG.md` has a `## <version>` entry;
   - there is no `.changeset/pre.json` and no pending changeset;
   - the version modules match;
   - the version is not a prerelease;
   - the `npm-publish` environment exists with its required reviewer, its `v*` tag rule, and admin bypass off (amendment 3; section 6.10).

   In `dry-run` mode the tag and environment rules become warnings, so a candidate on `main` can be validated before tagging.

   **Amendment 3:** a dry run on a commit without its version step (for example right after the milestone merge, at `0.0.0`) would fail the changelog and changeset rules. In `dry-run` mode these also become warnings, and the job then reports **pipeline check**. It reports **release candidate** only when every version rule passes. In `stage` mode every rule is an error.
5. **Full-CI evidence:** `gh api` lists the CI workflow's `workflow_dispatch` runs for `GITHUB_SHA`. It requires one that succeeded, with the job `validate / cross-platform determinism` succeeded in the same attempt (TD-27, review G-1, G-6). It is required in `stage` mode and reported in `dry-run`.
6. `pnpm run verify`, `pnpm bundle-size`, `pnpm test:e2e` are **not** repeated. The full CI run on the same SHA is the evidence (step 5). Repeating them only adds time and flakiness.
7. `pnpm check-licenses`; `pnpm audit --prod --audit-level high` (review C-5; registry flakiness: re-run the job).
8. `pnpm build:publish`, then `node scripts/check-packages.ts --out release-tarballs`. This packs, checks contents, installs each closure independently, keeps the seven tarballs, and writes `SHA256SUMS` and `integrity.json` (sha512, in npm's `dist.integrity` format).
9. Record the seven SHA-256 and sha512 values outside the artifact too, because `SHA256SUMS` would travel with any tampered tarball (V-5, corrected by amendment 3, which settles which check uses which copy):
   - as **job outputs** of `verify`: `node-lanes`, `rehearsal`, and `publish` compare the downloaded tarballs with these;
   - in the job log and the job summary: the maintainer copies them into a file for `verify-staged.ts` (V-12);
   - `release-verify.yml` uses `integrity.json` from the artifact and the digest in the signed attestation. Both must equal the registry's.

   None of this protects against a compromised `verify` job, which produces the values.
10. Upload the artifact `release-tarballs` (retention 30 days).

**Job `node-lanes`** (all modes). Matrix Node `22.18.0` and `26` (TD-31 D-13); `permissions: { contents: read }`. Downloads the artifact, compares the digests with the job outputs of `verify` (step 9), then runs `node scripts/check-packages.ts --from release-tarballs --cli-only`.

**Job `rehearsal`** (`dry-run` only). It has **exactly the publish job's shape and permissions minus `id-token`**: `permissions: {}`, no checkout, no environment. Downloads the artifact, checks the digests, checks `npm --version` >= 11.15.0, and runs `npm stage publish --dry-run --access public --tag latest <tarball>` in dependency order (amendment 3: the staging command itself, not `npm publish`). This proves that artifact transfer works with no repository permissions (inferred item 4), and that npm accepts each packed manifest.

**Limit (amendment 3):** a dry run stops before provenance and upload, and this job has no OIDC permission. The OIDC exchange, the trust configuration, provenance, and staging itself are first exercised by the first `stage` run. Nothing goes live there, and the recovery rules of section 6.11 apply.

A **release candidate** in this plan is the merged version-PR commit on `main` (amendment 3), once the full CI tier and a `dry-run` of `release.yml` have passed on exactly that commit. Runs on earlier commits are pipeline checks only. No RC is published (TD-31 D-6). Amended rationale (V-9): npm requires an explicit `--tag` for a prerelease version [N4], so an RC would need a separate dist-tag path. The Changesets guide also says a new package published in pre mode still gets `latest`; that statement is from Changesets, not npm, and is not relied on.

### 6.7 Workflow 4: protected publication (`release.yml`, job `publish`)

```yaml
# Sketch: exact syntax settled in implementation.
publish:
  needs: [verify, node-lanes]
  if: inputs.mode == 'stage' && github.ref_type == 'tag'
  runs-on: ubuntu-latest
  timeout-minutes: 20
  environment: npm-publish # required reviewer; tag rule v*; no secrets
  permissions:
    id-token: write # nothing else: no contents, no actions
  steps:
    - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
      with: { node-version: '24.x exact', package-manager-cache: false }
    - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2
      with: { name: release-tarballs, path: release-tarballs }
    # Amendment 3: compare each tarball's sha512 with needs.verify.outputs (passed through env),
    # not only with SHA256SUMS from the artifact.
    - run: sha512 comparison # inside release-tarballs
    - run: test npm version >= 11.15.0 # fail otherwise; npm is never self-upgraded from the registry
    # V-6: iterate the explicit seven names in dependency order (core, config, adapters, indexing,
    # runtime-browser, ui, yoursearch); map each to exactly one tarball; fail on a missing or extra file.
    # V-2: explicit provenance, so a missing attestation fails the publish instead of being skipped.
    - run: npm stage publish --provenance --access public --tag latest <tarball> # x7; stage ids and transparency-log indexes to the job summary
```

- **Why no checkout:** the job that can mint the OIDC token runs no repository code, no install scripts, and no build. It reads no cache. It handles only the checksummed artifact that `verify` produced from the tag.
- **Dist-tag:** `latest` for a stable version. A prerelease version is refused unless an explicit `next` path is approved later (no RC in v0.1).
- **No token** exists anywhere: there is no `NODE_AUTH_TOKEN` and no `registry-url` writing an `.npmrc` that expects one. The implementation follows npm's current trusted-publishing workflow example for the exact `setup-node` inputs.
- **Trusted publisher config per package (M-11):** repository `Mahipkaushal/yoursearch`, workflow `release.yml`, environment `npm-publish`, allowed actions: stage only (`--allow-stage-publish`). The configuration names no branch or tag, so the environment's `v*` rule supplies that restriction (section 6.10).
- **Explicit provenance (V-2):** `--provenance` makes the client generate the Sigstore bundle or fail, instead of relying on the automatic enablement, which needs a successful visibility lookup and otherwise continues silently **[Source]** [S2]. `--access public` is required for provenance on a new or non-public package **[Source]** [S3]. This also removes any difference between the npm 12.2.3 source read for this plan and the npm 11.x bundled with the pinned Node 24 (>= 11.15.0 asserted; `--provenance` has existed since npm 9.5).
- **Pre-approval check (V-12):** before approving on npmjs.com, the maintainer runs a local script (`scripts/verify-staged.ts`, new) with their 2FA session, from a separate clone at a pinned commit that is not the release (section 19.6). It lists the staged versions of the seven packages (`npm stage list`), downloads each (`npm stage download`), and compares its sha512 with the values recorded by the release run, which the maintainer copies from the job summary into a file. OIDC tokens cannot run these subcommands [N4]; the maintainer's session can. Approve only if all seven match, no other staged version is pending, and the provenance check below passes, and then only the stage ids that the script printed (section 19.6).
- **Provenance approval rule (amendment 3, maintainer decision; replaces the amendment 2 rule that npm itself must show the attestation).** Before approval, all seven staged packages must have a valid signed attestation in the Sigstore transparency log. npm documents no provenance among the fields shown for a staged version [N3], so the check does not rely on npm. For each package, `verify-staged.ts` must pass **every** step:
  1. takes the log index that the `publish` job recorded, and fetches the entry;
  2. verifies the log's **inclusion proof** for the entry against a checkpoint signed by the log, and the log's signed timestamp;
  3. verifies the **certificate chain** up to Sigstore's trusted root, and that the certificate was valid **at the logged signing time**. These certificates live for about 10 minutes, so a check against today's date would reject every genuine one;
  4. requires the **issuer** `https://token.actions.githubusercontent.com` and the exact **workflow identity** `https://github.com/Mahipkaushal/yoursearch/.github/workflows/release.yml@refs/tags/v<version>`, the release commit as the maintainer noted it when tagging, the numeric ids of the repository and its owner, the `npm-publish` environment, a GitHub-hosted runner, and the approved release run. The expected values come from the release itself, never from the certificate (ids, environment, and noted commit: section 19.6);
  5. rebuilds the provenance statement from the **downloaded staged tarball's** sha512, the package name and version, and the verified values, requires its hash to equal the logged one, and verifies the **signature** over it with the verified certificate. This binds the exact tarball digest.

  Only the hash and signature comparison of step 5 has been tried so far, on a published package (section 5, item 19). **Approval stays blocked until the complete verifier is implemented and passes the tests of section 11.** U-14 and U-15 are open gates (section 14).

  **Missing or invalid evidence for any package blocks approval of all seven.** The stagings are rejected and the next step is decided. An npm version that changes the statement's layout also fails this check: it fails closed.
- **The first staged release is a verification-only gate (amendment 3, maintainer decision).** It stays unapproved until all seven packages pass the complete verification above. Successful staging, or an attestation that is merely visible (in npm, the job log, or the transparency log), is never sufficient for approval. If the verification cannot be completed, the stagings are rejected.
- **After approval (amendment 3, maintainer decision; how it runs was replaced by section 19.7):** the pinned verifier (originally `release-verify.yml`) must confirm that the registry still associates the provenance with each package, by the **same complete cryptographic verification** as before approval (section 6.8). If it is missing or invalid, the **release verification has failed**. It is never waived silently: the finding is recorded, the affected versions are deprecated where appropriate, and a corrective release follows (section 6.11).
- **Direct publishing is not pre-authorized (amendments 2 and 3).** If the registry turns out to drop provenance from staged versions in general (U-1), a corrective release through the same staged path would lose it too. The alternative, a trust configuration that allows direct publish with `npm publish --provenance --access public` (documented to attach provenance [N1]), leaves the GitHub environment approval as the only human gate. It needs a separate maintainer approval at that point.

### 6.8 Workflow 5: post-publication verification (`release-verify.yml`)

> **Replaced by section 19.7 (2026-12-26).** The verification after the approval is no longer a workflow. The maintainer runs `verify-published.ts` from the pinned verifier clone, and no release is complete without it. `release-verify.yml` remains as an installation check only, with the script `check-published-install.ts`. The rest of this section describes the first version.

It is separate, because the versions go live only after the maintainer approves the stagings on npmjs.com.

- Trigger: `workflow_dispatch`, inputs `version`, `release_commit` (section 19.6), and `release_run_id` (V-8), validated inside the script against `^\d+\.\d+\.\d+$`, `^[0-9a-f]{40}$`, and `^\d+$` (passed via `env`). `permissions: {}` at workflow level. The job has `contents: read, actions: read`. It downloads `release-tarballs` (with `integrity.json`) from the run named by `release_run_id`, and checks that this run belongs to `release.yml`, ran on tag `v<version>`, and succeeded.
- `node scripts/verify-published.ts` (new) checks for each of the seven packages:
  - `npm view <pkg>@<version>` exists;
  - `dist.integrity` equals the recorded sha512, so the **published bytes are the checked bytes**;
  - internal dependencies are exactly `<version>` and internal peers `^<version>`, with no `workspace:` or `catalog:`;
  - **provenance (amendment 3):** the registry serves an SLSA provenance attestation for the version (`/-/npm/v1/attestations/<pkg>@<version>`; npm's own publish attestation does not count). It passes the complete verification of section 6.7 (inclusion proof, signature, certificate chain, issuer, workflow identity), and it names the registry tarball's sha512, repository `Mahipkaushal/yoursearch`, `.github/workflows/release.yml`, `refs/tags/v<version>`, the tag's commit, and the run `release_run_id`. **Required for all seven;** missing or invalid is a failure;
  - `dist-tags.latest` is `<version>`.
- **Only if all of this passes** (section 19.6), a fresh project installs the seven packages from the registry, compares what npm installed with the recorded digests, runs `npm audit signatures` (registry signatures, and the validity of the attestations that exist; it does not fail when one is missing, so it supplements the provenance check and never replaces it), and runs the CLI smoke (`--version`, `init`, `build --strict`, `query`) by reusing `check-packages` with registry specifiers.
- **Release-age rule (amendment 3):** `check-packages` installs with `--before` 7 days ago, which would exclude a version published minutes earlier. Here the seven names, and only those, are exempted with npm's `min-release-age-exclude`. Third-party dependencies keep the 7-day rule.
- Run it the same day: the versions are already live, and the artifact is kept for 30 days. A failure cannot be undone, only corrected (section 6.11).
- No write permission. The maintainer creates the GitHub Release by hand from `v0.1.0` with the changelog text (M-14), so no workflow needs `contents: write`.

### 6.9 First publication: the bootstrap (S3-D6, amended by V-1, V-3, V-4, V-5, V-12; needs authorization under TD-31 D-6)

The bootstrap has two phases. Phase A creates the packages with **code-free placeholders** and can run as soon as the org exists, independent of the release. Phase B runs on release day, because a trust configuration expires unless a publish succeeds within 2 days.

**Account prerequisites (V-10):**

- GitHub 2FA with a passkey or security key on the owner account;
- npm 2FA with a security key, for authorization and writes;
- recovery codes for both stored offline;
- the org requires 2FA for its members, and has no other members.

**Phase A: create the packages (once, after M-3; authorized separately; before `milestone/m5-release` merges to `main`, amendment 2).**

1. `node scripts/make-bootstrap-tarballs.ts <dir>` (new, S3) writes seven placeholder tarballs. Each has:
   - the real package name, version `0.0.0-bootstrap.0`, `license: MIT`, the repository metadata, and `publishConfig.access: public` for the scoped six;
   - a README saying the name is reserved for YourSearch and that the first release is pending.

   No code, no `bin`, no `exports`, no scripts. The script prints their SHA-256 values.
2. `npm login` (web login with the security key), with npm >= 11.15.0 locally. No token is created.
3. For each tarball: `npm stage publish --access public --tag bootstrap <tarball>`. A prerelease needs an explicit tag [N4], and `bootstrap` keeps it off `latest`.
   - Each package is created, and the public placeholder `0.0.0-stage` appears.
   - A similarity rejection of `yoursearch` surfaces here, long before the release (R-3).
   - **Never approve these stagings.** If one is approved by mistake, a code-free `0.0.0-bootstrap.0` goes live under `bootstrap`. Deprecate it with `npm deprecate`; no product code is exposed.
4. `npm stage list` for the seven packages records the seven stage ids. Then `npm logout`, and confirm that `~/.npmrc` holds no token (V-3).

**Phase B: release day (first release only).** Preconditions:

- the version PR is merged;
- the full CI tier passed on the release commit;
- a `dry-run` of `release.yml` succeeded on `main` at that commit;
- the tag `v0.1.0` is pushed.

Steps:

1. Confirm that the `npm-publish` environment exists **with its protections** (M-5). GitHub would otherwise create it unprotected on first use, and its name alone would satisfy npm (amendment 3). Then `npm login` again (security key).
2. For each package: `npm trust github <pkg> --file release.yml --repo Mahipkaushal/yoursearch --env npm-publish --allow-stage-publish`, never `--allow-publish` (or the npmjs.com form). npm does not check the configuration when it is saved; an error appears only in the stage run. The exact flags are confirmed against `npm trust --help` at that time. **The 2-day (48-hour) window starts here (V-4).** An expired configuration must be deleted and created again, which starts a new window. The stage run and the approval must both finish within it, because it is not documented whether staging alone counts as the "first successful publish". *Updated (section 19.8):* on the first staging, the stop before the approval has priority over this window.
3. `npm stage reject <id>` (2FA) for each placeholder staging. Then confirm that `npm stage list` shows nothing pending for the seven packages.
4. Dispatch `release.yml` `mode=stage` on `v0.1.0`, and approve the `npm-publish` environment.
5. `node scripts/verify-staged.ts` (V-12): the seven OIDC stagings exist, nothing else is pending, each staged tarball's sha512 equals the value recorded by the release run (V-5), and each passes the complete attestation verification for that exact digest, repository, workflow, tag, and commit (amendment 3, section 6.7). Without a complete, tested verifier this step cannot pass. The first staged release exists only to be verified here: successful staging or a visible attestation is not enough (section 6.7).
6. Approve the seven stagings with 2FA, by the stage ids that step 5 printed (section 19.6), **only if step 5 passed in full**. One by one, the order is `core`, `config`, `adapters`, `indexing`, `runtime-browser`, `ui`, `yoursearch`, so no live package depends on one that is not live yet. A batch is not atomic: check that all seven went live, and see section 6.11 if not. *Updated (section 19.10):* a pass of step 5 is not enough. The maintainer has to authorize the approval after gate A, and an interrupted session is not continued without a new authorization. *Clarified (section 19.8):* no package may be approved before all seven have passed. The approvals stay separate operations, and the order applies to them within one session. It is not a release of `core` before the rest, and on the first staging the process stops before this step. If step 5 did not pass, reject them and decide the next step (the direct-publish fallback needs a separate approval).
7. `npm logout`; confirm `~/.npmrc` holds no token.
8. `verify-published.ts` from the pinned verifier clone, right after the approval and before step 7's logout (section 19.7). **Mandatory:** the release is not complete without it. Then `release-verify.yml`, which only checks the installation. If either fails, follow section 6.11. Then set "Require two-factor authentication and disallow tokens" on each package (M-13).

Alternatives (section 16, S3-D6):

| Option | Description | Assessment |
| --- | --- | --- |
| (a') | The original plan: stage the real `0.1.0` tarballs locally on release day, configure trust, reject them, then stage through OIDC | Superseded by V-1. The staged `0.1.0` occupies the version index until rejected, and one slip (approving it, or typing `npm publish`, which a session allows after 2FA) ships `0.1.0` from a laptop without provenance, permanently. It also delays name creation to release day |
| (b) | Approve local stagings of the real tarballs | `0.1.0` has no provenance. Simpler (one round) |
| (c) | A stage-only granular token in the environment, so CI creates the packages | Introduces a secret (D-6 authorization) |
| (d) | Interactive `npm publish` with 2FA | No review step and no provenance |

### 6.10 Why ordinary pushes, PRs, and version PRs cannot publish

1. No workflow except `release.yml` has `id-token: write`, and in `release.yml` only the `publish` job has it.
2. `release.yml` has no `push`, `pull_request`, or `schedule` trigger. Only a person with write access can dispatch it. **Corrected (amendment 3):** a dispatch runs the workflow file of the branch or tag selected, so a modified `release.yml` on a branch could be dispatched, and npm's trust configuration checks the file name but no branch or tag. The barrier is the environment (items 3 and 4).
3. `publish` runs only when `mode == stage` **and** the ref is a tag. The environment `npm-publish` accepts only `v*` tags. The tag ruleset lets only the owner create `v*` tags. The environment must exist with these protections **before** any trusted publisher is configured, because GitHub creates a missing environment without protection (amendment 3). The preflight checks it.
4. Environment approval by the maintainer is required. Admin bypass is off.
5. The npm trusted publisher accepts only `release.yml` in this repository with environment `npm-publish`, and only for staging. Going live needs the maintainer's 2FA on npmjs.com.
6. There is no npm token in the repository, its environments, or its secrets. After 0.1.0, tokens are disallowed per package.
7. The preflight refuses a tag that does not match the lockstep version or is not on `main`. The publish job publishes only the seven checksummed tarballs produced by `verify` in the same run, iterating an explicit list of the seven names and failing on a missing or extra file (V-6).
8. A workflow test (V-7) fails if any workflow other than the `publish` job, or any package script, runs `changeset publish`, `changeset git-tag`, `pnpm publish`, `npm publish`, `npm stage publish` (other than `--dry-run` in the rehearsal), `npm stage approve`, or `npm dist-tag` (the last three added by amendment 3; `npm stage publish` is the command that actually uploads).
9. **Outside CI** (not a technical barrier): the maintainer's local session can still publish after 2FA, even with tokens disallowed. The runbook therefore keeps sessions short: log in for the bootstrap and approvals only, and `npm logout` afterwards (V-3).

### 6.11 Rollback (review C-10; in `RELEASING.md`)

| When | Action |
| --- | --- |
| Partial stage run (amendment 3) | Some packages were staged and the job failed. A plain re-run would collide with the versions already staged: `npm stage reject` those first, then re-run the job |
| Before approval | `npm stage reject` each staging. Nothing went live. If the fix needs a new commit, the retag rule of section 6.3 applies |
| Partial approval (amendment 3) | Some of the seven are live. *Replaced (section 19.10):* the rest is not simply approved. Stop, check all seven with `verify-partial.ts`, and go on only if it passes and with a new authorization. If the maintainer decides against it, or one cannot be approved, fix forward: deprecate the live versions where appropriate and release a new version of all seven. The tag never moves |
| Provenance missing or invalid after approval (amendment 3) | Release verification failure, never waived silently. Record it, `npm deprecate` the affected versions where appropriate, and publish a corrective release under a new version, which passes gates A and B like any other (section 19.10). If the cause is the staged path itself, the corrective path needs a separate approval (section 6.7) |
| After approval | Never unpublish to "fix" a release. Run `npm deprecate <pkg>@<version> "<reason>"`, release a patch through the same path, and move `latest` with `npm dist-tag` only if needed |
| GitHub Release or tag | Immutable once the release is published (M-8). Fix forward with a new version |

## 7. Security Controls and Permissions

| Workflow / job | Trigger | `permissions` | Environment | Secrets | Cache | Repository code runs |
| --- | --- | --- | --- | --- | --- | --- |
| `ci.yml` gate | push, PR, dispatch | `contents: read`, `pull-requests: read` | - | `github.token` (read) | - | no |
| `ci-matrix.yml` test, browsers, determinism, packages | via `ci.yml` | `contents: read` | - | none | pnpm store, Playwright browsers (validation only) | yes (untrusted for forks; read-only token) |
| `release.yml` verify | dispatch | `contents: read`, `actions: read` | - | `github.token` (read) | **none** | yes (from the tag) |
| `release.yml` node-lanes | dispatch | `contents: read` | - | none | none | yes |
| `release.yml` rehearsal | dispatch, dry-run | `{}` | - | none | none | **no** |
| `release.yml` publish | dispatch, stage, tag | **`id-token: write` only** | **`npm-publish`** | none (OIDC only) | **none** | **no** |
| `release-verify.yml` | dispatch | `contents: read`, `actions: read` | - | `github.token` (read) | none | yes |

### 7.1 Action pins (resolved 2026-12-25 with `git ls-remote` against each action's repository) **[Repo]**

| Action | Today | Proposed | Commit SHA | Released | Runtime |
| --- | --- | --- | --- | --- | --- |
| `actions/checkout` | `@v4` | v7.0.1 | `3d3c42e5aac5ba805825da76410c181273ba90b1` | 2026-07-20 | node24 |
| `actions/setup-node` | `@v4` | v7.2.0 | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` | 2026-12-02 | node24 |
| `pnpm/action-setup` | `@v4` | v6.1.1 | `73e46992e05b19abd31f2f3c20e0e7370d762115` (commit; annotated tag object `9bbca1e9...`) | 2026-11-03 | node24 |
| `actions/upload-artifact` | `@v4` | v7.0.2 | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` | 2026-10-07 | node24 |
| `actions/download-artifact` | `@v4` | v8.0.2 | `9000827ccba6bdab643e8b6fd33ac0654aef8333` | 2026-10-07 | node24 |
| `actions/cache` | `@v4` | v6.1.0 | `55cc8345863c7cc4c66a329aec7e433d2d1c52a9` | 2026-06-26 | node24 |

- Every proposed release is older than 7 days, matching the repository's release-age rule (TD-02).
- The implementation re-resolves each SHA immediately before editing. It pins the **commit**, peeling annotated tags (`^{}`), not the tag object.
- No third-party publishing action (for example `changesets/action`) is introduced.

### 7.2 Supply-chain checks

| Check | Where | Gate |
| --- | --- | --- |
| Frozen lockfile, `minimumReleaseAge` 7 days, `allowBuilds` deny-by-default | everywhere (unchanged) | hard |
| Licence allowlist (`check-licenses`) | CI test job (Linux Node 24), `release.yml` verify | hard |
| Packed contents (`check-packages --contents-only`) | CI `packages` job (amendment 2) | hard |
| Packed contents and independent install (full `check-packages`) | `release.yml` verify, node-lanes | hard |
| `pnpm audit --prod --audit-level high` | `release.yml` verify only | hard (re-run on registry errors). An advisory without a fix passes only as a documented exception that the maintainer has explicitly approved (TD-31, with a reason and a review date; amendment 3), through pnpm's audit ignore configuration; the exact pnpm 11 setting is confirmed at implementation (amendment 2) |
| Tarball checksums (SHA-256, sha512) across jobs, compared with `verify`'s job outputs and also recorded in the log and job summary (V-5, amendment 3); registry `dist.integrity` (sha512) after publication | `release.yml`, `release-verify.yml` | hard |
| Staged tarballs equal the recorded sha512 before approval (V-12) | maintainer's local `verify-staged.ts` | hard (by procedure) |
| Provenance generated (`--provenance`, V-2) | `release.yml` publish | hard |
| Before approval: complete attestation verification (inclusion proof, signature, certificate chain, issuer, workflow identity) for the exact digest, repository, workflow, tag, and commit (amendment 3) | maintainer's local `verify-staged.ts` | hard (by procedure); blocks approval. **Not implemented:** approval is blocked until it is complete and tested |
| After approval: the registry serves valid provenance for all seven, from the approved stagings (amendment 3, section 19.7); `npm audit signatures` in addition | `verify-published.ts` in the pinned verifier clone; `release-verify.yml` for `npm audit signatures` | hard; a failure needs deprecation where appropriate and a corrective release |
| `npm-publish` environment protections present (amendment 3) | `release.yml` preflight | hard in `stage` mode |
| No publish command outside the publish job (V-7) | workflow test in Vitest | hard |
| SHA-pinned actions; "Require actions to be pinned" setting | workflows; repository setting (M-4) | hard (after M-4) |
| Dependabot for GitHub Actions | `.github/dependabot.yml` (S3-D14) | PRs through normal CI |

### 7.3 Dependabot proposal (S3-D14)

```yaml
version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
    cooldown:
      default-days: 7 # the repository's release-age rule (TD-02)
    groups:
      actions:
        patterns: ['*']
```

The `npm` ecosystem stays deferred after v0.1 (review C-12):

- The 7-day `minimumReleaseAge`, exact pins, and the TypeScript 6.0.x hold (TD-18) would make automated npm PRs noisy.
- They would also often be unmergeable.

Dependabot PRs run the same read-only CI as any PR.

### 7.4 Workflow lockfiles (S3-D13)

Not adopted for v0.1. SHA pins plus the "Require actions to be pinned to a full-length commit SHA" setting give the same guarantee for direct action references. Reasons:

- The lockfile is generated by the `gh actions-lock` extension, and `gh` is not installed on the development machine.
- Personal-account coverage of the "Require lockfile" policy is not documented.
- Reusable-workflow calls are not locked.
- Revisit after v0.1.

## 8. Files Expected to Change During S3 Implementation

| File | Change |
| --- | --- |
| `package.json` | devDependency `@changesets/cli` `3.2.0` (exact); scripts `changeset`, `version-packages`, `release:preflight`, `verify-published` |
| `pnpm-lock.yaml` | the new development dependency and its transitive closure only |
| `.changeset/config.json` (new) | section 6.2 |
| `.changeset/README.md` (new) | short pointer to `RELEASING.md` (replaces the generated text) |
| `.github/workflows/ci.yml` | SHA pins (none today in this file besides the reusable call), `timeout-minutes`, explicit job permissions |
| `.github/workflows/ci-matrix.yml` | SHA pins at current majors; timeouts; `check-licenses` step; `packages` job; preflight step on `release/*` |
| `.github/workflows/release.yml` (new) | jobs verify, node-lanes, rehearsal, publish |
| `.github/workflows/release-verify.yml` (new) | post-publication verification |
| `.github/dependabot.yml` (new, if S3-D14) | section 7.3 |
| `scripts/release-preflight.ts` (new) + `scripts/test/release-preflight.test.ts` | tag, version, lockstep, changelog, pre mode, pending changesets, ancestry, fixed group = published list, no prerelease, environment protections; pipeline check versus release candidate in `dry-run` mode (amendment 3) |
| `scripts/check-packages.ts` + `scripts/test/check-packages.test.ts` | `--out <dir>` (keep tarballs, write `SHA256SUMS` and `integrity.json`), `--from <dir>` (check existing tarballs), `--cli-only` (node lanes) |
| `scripts/verify-published.ts` (new) + `scripts/test/verify-published.test.ts` | registry checks of section 6.8, with the `release_run_id` input, required provenance with signer checks, and the release-age exemption for the seven names (amendment 3) (registry responses mocked in tests) |
| `scripts/make-bootstrap-tarballs.ts` (new) + `scripts/test/make-bootstrap-tarballs.test.ts` | V-1: seven code-free placeholder tarballs at `0.0.0-bootstrap.0` (manifest and README only; no code, `bin`, `exports`, or scripts); tests assert the exact file list and manifest of each |
| `scripts/verify-staged.ts` (new) + `scripts/test/verify-staged.test.ts` | V-12: local pre-approval check (`npm stage list` / `view` / `download` for the seven packages, sha512 against the recorded values, nothing else pending, and the complete attestation verification of section 6.7 per amendment 3); npm and log calls mocked in tests, with a recorded public entry and a test trust root as fixtures, and the cases of section 11. How it does the Sigstore checks is open (U-15); no dependency is added without a separate maintainer approval |
| `pnpm-workspace.yaml` (only if an audit exception is needed) | a documented audit exception through pnpm's audit ignore setting (amendment 2); none is needed today (`pnpm audit --prod --audit-level high` clean on 2026-12-25) |
| `scripts/test/workflows.test.ts` (new) | section 11 criteria 4 and 5, plus V-7: full-SHA pins with version comments; `id-token: write` only in the publish job; no `pull_request_target`, `workflow_run`, or extra secrets; no cache in release jobs; timeouts everywhere; no `changeset publish`, `changeset git-tag`, `pnpm publish`, or non-dry-run `npm publish` or `npm stage publish`, `npm stage approve`, or `npm dist-tag` outside the publish job or in any package script (amendment 3) |
| `RELEASING.md` (new) | runbook: account prerequisites (V-10), version PR, full CI, dry run, tag, bootstrap phases A and B (first release only) with session hygiene (V-3), stage, pre-approval check (V-12), approvals and their order, verification, GitHub Release, rollback; the merge freeze, the retag rule, partial staging and approval, an expired trust configuration, and provenance failures (amendment 3) |
| `SECURITY.md` | supported versions (latest `0.1.x` minor once released; until then `main`); how to verify provenance (the package page on npmjs.com for source commit and workflow, and `npm audit signatures`, stating that it does not report missing provenance; amendment 3); reporting text unchanged (works once M-1 is done) |
| `CONTRIBUTING.md` | changesets for user-facing changes; new scripts; link to `RELEASING.md` |
| `docs/TECHNICAL_DECISIONS.md` | TD-19 implemented; TD-31 open items 2 and 3 answered; S3 decisions; dependency admission record for `@changesets/cli` |
| `docs/SECURITY_AND_PERFORMANCE.md` | section 2.11 status table (licence check and packed contents in CI, audit in release, publishing path, Dependabot for actions) |
| `docs/IMPLEMENTATION_ROADMAP.md` | M5 status line (S3 implemented) |
| `docs/ARCHITECTURE.md` | section 2 layout, only where it lists scripts or workflows |
| `docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md` | implementation record (section 19, added at implementation; section 18 is the amendment log) |

**Not changed by S3:**

- the seven package manifests and all package sources;
- budgets, limits, or the TD-27 tiers;
- `pnpm-workspace.yaml` (unless the admission review of `@changesets/cli` finds an install script to deny, or a documented audit exception is needed).

No `CHANGELOG.md` is created in S3: the version step creates them at release time.

## 9. Manual Maintainer Actions

Claude Code cannot perform any of these: they need the maintainer's GitHub or npm account, 2FA, or a decision.

| ID | Action | Exact path or command | When | Blocks |
| --- | --- | --- | --- | --- |
| M-0 | **Account security** (V-10) | GitHub: 2FA with a passkey or security key on the owner account. npm: 2FA with a security key for authorization and writes. Store recovery codes for both offline. After M-3: org settings require 2FA for members; no other members | Now | M-3, M-5, M-10 |
| M-1 | **Enable private vulnerability reporting** | Repository Settings > Security and quality > Advanced Security > Private vulnerability reporting > Enable. Check: `GET /repos/Mahipkaushal/yoursearch/private-vulnerability-reporting` returns `"enabled": true` | Now (release blocker C-2) | RC |
| M-2 | npm account hygiene | 2FA enabled for authorization and writes; local npm >= 11.15.0 (`npm --version`; local 11.21.3 qualifies) | Before M-3 | M-3, M-10 |
| M-3 | **Create the free npm org `yoursearch`** (needs S3-D7, which changes D-2's "no org yet") | npmjs.com > profile menu > Add Organization > name `yoursearch` > Free plan. If refused or taken: stop; a fallback needs a new decision (D-2) | When the maintainer is ready to claim the namespace, and **before `milestone/m5-release` merges to `main`** (amendment 2) | M-10, any publish |
| M-4 | Actions settings | Settings > Actions > General: (a) Actions permissions: allow only actions by GitHub plus `pnpm/action-setup` (an allowlist), and tick **Require actions to be pinned to a full-length commit SHA**, *only after the SHA-pinned workflows are on `main`*. Whether it accepts the local reusable call `./.github/workflows/ci-matrix.yml` can only be seen with the setting on (V-11, amendment 3): enable it, run CI once, and turn it off again if the call is refused; (b) Fork PR approval: **Require approval for all external contributors**; (c) Workflow permissions: **Read repository contents and packages permissions**; (d) untick **Allow GitHub Actions to create and approve pull requests** | (a) after the S3 merge to `main`; (b) to (d) now | - *Added 2026-12-26:* whether it blocks an approval is not decided; proposal in section 19.10 |
| M-5 | **Create environment `npm-publish`** | Settings > Environments > New environment `npm-publish`. Required reviewers: Mahipkaushal. **Prevent self-review: off** (sole maintainer). Wait timer: none. Deployment branches and tags: Selected branches and tags > Add deployment branch or tag rule > Tag > `v*`. **Deselect** "Allow administrators to bypass configured protection rules". No secrets, no variables | Before tagging, and always **before any trusted publisher is configured** (amendment 3): GitHub creates a missing environment without protection | M-11, publish job |
| M-6 | Tag ruleset | Settings > Rules > Rulesets > New ruleset > New tag ruleset: name `release-tags`, enforcement Active, target `v*`, restrict creations, updates, deletions, block force pushes; bypass: repository admin (the owner). The bypass is also what permits a recreated tag under the retag rule (section 6.3) | Before tagging `v0.1.0` | - *Added 2026-12-26:* whether it blocks an approval is not decided; proposal in section 19.10 |
| M-7 | Branch ruleset for `main` | New branch ruleset: target default branch; require a pull request (0 approvals); required checks `validate / test (ubuntu-latest, Node 22)`, `(ubuntu-latest, Node 24)`, `(windows-latest, Node 22)`, `(windows-latest, Node 24)`, `validate / browsers (ubuntu-latest, Node 24)`, `validate / packages (ubuntu-latest, Node 24)`; block force pushes; restrict deletions. Not macOS or determinism (TD-27) | After S3 merges (the `packages` check must exist) | - *Added 2026-12-26:* whether it blocks an approval is not decided; proposal in section 19.10 |
| M-8 | Release immutability | Settings > General > Releases > Enable release immutability | Before the `v0.1.0` GitHub Release | The GitHub Release (M-14), and not the approval on npm |
| M-9 | Dependency graph | Settings > Security and quality > Advanced Security > Dependency graph: confirm enabled (Dependabot and any later dependency review rely on it) | With S3-D14 | - *Added 2026-12-26:* whether it blocks an approval is not decided; proposal in section 19.10 |
| M-10 | **First-publication bootstrap** (needs S3-D6) | Section 6.9. Phase A: `make-bootstrap-tarballs.ts`, `npm stage publish --access public --tag bootstrap` x7 of the code-free placeholders, `npm stage list`, `npm logout`. Phase B: `npm trust github ... --allow-stage-publish` x7, `npm stage reject` x7 of the placeholders, `npm stage list` empty | Phase A: after M-3, authorized separately, before the merge to `main` (amendment 2). Phase B: release day, before the stage run | first publish |
| M-11 | Trusted publishers | Part of M-10 phase B step 2: `release.yml`, `Mahipkaushal/yoursearch`, environment `npm-publish`, stage only. **The stage run and the approval must both finish within 2 days** (V-4) | Release day | publish |
| M-12 | Approvals | Approve the `npm-publish` deployment in the run; run `verify-staged.ts` (V-12); approve the seven stagings with 2FA by their verified stage ids (section 19.6), in dependency order, only if all seven match, nothing else is pending, and each passes the complete attestation verification (amendment 3). **Blocked until that verifier is implemented and tested** (U-14, U-15). No single approval before all seven have passed; then seven separate approvals in one session, not atomic. The first staging stops before this action (section 19.8), and it needs the maintainer's own authorization after gate A (section 19.10). Then run `verify-published.ts` from the same clone, which must pass for all seven (section 19.7); `npm logout` | Each release | going live |
| M-13 | Disallow tokens | Each package > Settings > Publishing access > "Require two-factor authentication and disallow tokens" | After `0.1.0` is live | - |
| M-14 | GitHub Release | Releases > Draft a new release > tag `v0.1.0` > notes from the changelog > Publish | Only after `verify-published.ts` passed from the pinned verifier clone (section 19.7), after `release-verify.yml`, and with M-8 enabled | - |
| M-15 | Dispatches and merges | Full CI dispatch on the release commit (IST morning, TD-27); `release.yml` dry-run, then stage; `release-verify.yml`; merging the milestone PR and the version PR | Release sequence | - |
| M-16 | Decisions | **Done 2026-12-25** (amendments 2 and 3, sections 16.1 and 16.2). What remains is the separate authorizations listed in section 16.2 | - | - |

| Claude Code can implement (after approval) | Only the maintainer can do |
| --- | --- |
| Everything in section 8: Changesets config and dependency, scripts and tests, workflow files, Dependabot file, `RELEASING.md`, `SECURITY.md` and doc updates | Repository settings, environments, rulesets, private reporting, release immutability (M-1, M-4 to M-9) |
| Local validation and pushing `milestone/m5-release` (TD-31 D-10) | Account security, npm org, login, 2FA, staging, trust configuration, approvals, token policy (M-0, M-2, M-3, M-10 to M-13) |
| Preparing the version PR branch content when asked | Merging PRs; creating and pushing `v*` tags (ruleset); dispatching release workflows; approving deployments |

## 10. Implementation Sequence (S3, after approval)

1. **Admission and Changesets.** Install `@changesets/cli` 3.2.0 exactly and review its transitive closure:
   - licences: `pnpm licenses list --dev` for the new packages;
   - install scripts;
   - age: pnpm enforces 7 days.

   Then write `.changeset/config.json` and the root scripts, plus a test that the fixed group equals the published list. In a throwaway clone, run a trial `changeset` + `changeset status --verbose` (seven at `0.1.0`), then `version-packages`: the lockfile stays unchanged and the tests pass. Discard the clone.
2. **Scripts.** `release-preflight.ts`, the `check-packages` options, `verify-published.ts` (with `release_run_id`), `make-bootstrap-tarballs.ts` (V-1), `verify-staged.ts` (V-12), and `scripts/test/workflows.test.ts` (V-7), each with unit tests. U-15 is settled before the attestation verifier is written; if the answer is a dependency, stop for the maintainer's approval (amendment 3).
3. **CI hardening.** Read the release notes of each upgraded action first (V-11). Then SHA pins and majors, permissions, timeouts, `check-licenses`, the `packages` job, the preflight step. Push, and the partial CI run must be green. Compare the determinism reports with the previous run: the action upgrades must not change artifacts. The partial tier skips the determinism job, so S3 acceptance also needs a full CI run on the S3 head (amendment 3).
4. **Release workflows.** `release.yml` and `release-verify.yml`. GitHub validates workflow syntax on push. Invalid files show as failed runs. **[Inferred]** a dispatch-only file shows no run when valid.
5. **Dependabot** file (if S3-D14).
6. **Documentation.** `RELEASING.md`, `SECURITY.md`, CONTRIBUTING, TD-19 and TD-31, SECURITY_AND_PERFORMANCE section 2.11, roadmap, and this plan's implementation record.
7. **Validation and report.** Section 11. One commit per logical part or one S3 commit as preferred. Push after local validation (D-10). Stop for acceptance.

## 11. Validation and Acceptance Criteria

**S3 implementation acceptance (on the branch):**

*Clarified 2026-12-26:* this acceptance covers the implementation only. It does not close U-14 or U-15, and it authorizes no staging and no approval on npm. Both gates need the first staging, which can happen only after the merge to `main` (section 1, item 6). They block every approval on npm until then. U-16 (section 19.10) needs the approval itself, so it blocks the completion of the release and not the approval.

1. `pnpm run verify`, `pnpm bundle-size`, `pnpm check-licenses`, and `pnpm build:publish && pnpm check-packages` pass locally. `pnpm build` restores the development maps.
2. The new script tests pass. They cover:
   - the preflight rejecting a wrong tag, a non-lockstep manifest, a missing changelog entry, pre mode, a pending changeset, and a fixed group that differs from the published list;
   - `check-packages --out` writing seven tarballs with correct SHA-256 and sha512 values, and `--from` rejecting a modified tarball;
   - `verify-published` rejecting a wrong integrity, missing provenance, provenance that fails the complete verification or comes from another repository, workflow, tag, commit, or run (amendment 3), an internal range that is not exact, a wrong `latest`, and a `release_run_id` that is not a successful `release.yml` run on `v<version>`;
   - `make-bootstrap-tarballs` producing seven tarballs that contain only `package.json` and `README.md`, at `0.0.0-bootstrap.0`, with no `bin`, `exports`, `main`, or scripts (V-1);
   - `verify-staged` rejecting a staged sha512 mismatch, a missing staged package, and an extra pending staged version (V-12), and the attestation verifier passing every case in the table below (amendment 3);
   - the preflight reporting a pipeline check, not a release candidate, for an unversioned commit in `dry-run` mode, and failing in `stage` mode when the environment's protections are missing (amendment 3).
3. Trial versioning in a throwaway clone: `changeset status --verbose` lists exactly the seven packages at `0.1.0`, the lockfile is unchanged after `version-packages`, and the packed manifests carry `0.1.0` and `^0.1.0` (ui peer). Recorded in the implementation record; not committed.
4. Every `uses:` in every workflow is a 40-character commit SHA with a version comment. A test or script (`scripts/test/workflows.test.ts`) asserts it.
5. Only `release.yml` `publish` declares `id-token: write`. No workflow uses `pull_request_target`, `workflow_run`, or secrets other than `github.token`. No release job uses a cache. Every job has `timeout-minutes`. The publish step passes `--provenance --access public` and iterates the explicit seven names (V-2, V-6). No workflow outside the publish job, and no package script, runs `changeset publish`, `changeset git-tag`, `pnpm publish`, a non-dry-run `npm publish` or `npm stage publish`, `npm stage approve`, or `npm dist-tag` (V-7, amendment 3). The workflow test asserts all of this.
6. The CI push run is green with the new `packages` job and the licence step, and a full CI run on the S3 head is green (amendment 3). Determinism reports match the previous run. No Node 20 deprecation annotation remains.
7. Nothing is published, and no npm org, trusted publisher, token, environment, or setting is changed by Claude Code.
8. The complete attestation verifier of section 6.7 is implemented, and every case below is tested (amendment 3). Until then no staged package may be approved. Passing these tests does not close U-14, which needs real staged packages.

| Verifier test case | Expected result |
| --- | --- |
| Valid evidence: genuine entry, matching tarball, and matching expected identity | Accepted |
| Valid evidence whose short-lived certificate has expired since signing | Accepted: validity is judged at the logged signing time |
| Altered tarball (one bit changed) | Rejected |
| Invalid signature | Rejected |
| Missing inclusion proof; inclusion proof or checkpoint that does not verify | Rejected |
| Certificate expired or not yet valid at the logged signing time | Rejected |
| Invalid certificate: broken chain or untrusted root | Rejected |
| Wrong issuer | Rejected |
| Wrong repository; wrong workflow file | Rejected |
| Wrong tag, or a branch instead of a tag; wrong commit | Rejected |
| Missing log entry; log unreachable | Rejected |
| Any one of the seven packages rejected | Approval of all seven blocked |

**Deferred to S7/S8:**

| Criterion | Requires |
| --- | --- |
| `release.yml` dry-run green on `main` (verify, node-lanes, rehearsal), first as a pipeline check after the merge, then as the release candidate on the version-PR commit (amendment 3) | the merge; the version PR |
| Bootstrap phase A (any time after the org) | M-0, M-3, M-10 |
| Bootstrap phase B, stage run, `verify-staged.ts` match, approvals, `verify-published.ts` passed from the pinned verifier clone (section 19.7), `release-verify.yml` green: integrity equal, valid provenance served for all seven, `npm audit signatures` clean | M-5, M-10, M-11, M-12 |
| The GitHub Release | M-14 |

## 12. Outstanding Engineering Decisions

| ID | Item | Current evidence | Recommendation | Before v0.1? |
| --- | --- | --- | --- | --- |
| O-1 | 10,000-document corpus over the default budgets (TD-31 open item 5) | M1 synthetic 10k: 27.5 MiB raw, 7.52 MiB gzip, against 25 MiB and 5 MiB | In S6: (a) validate "large projects" with a 10,000-document corpus generated to fit the defaults (shorter documents; record its sizes), and (b) run the M1 synthetic 10k once as a diagnostic with explicitly raised build and client limits, recorded as over the defaults. No default changes (TD-31 budgets unchanged). **Decided 2026-12-25 (amendment 2): option B instead:** v0.1 capacity is reported in index bytes; the existing M1 synthetic 10,000-document corpus runs in S6 as a diagnostic with explicitly raised limits, recorded as over the defaults (TD-31 open item 5, D-9 amended) | Decided; no code change |
| O-2 | No cumulative build-work budget; all drafts held in memory until the end | SECURITY section 2.4 "Still open"; S2-D15 | Documented limitation for v0.1. The S5 guide recommends a CI `timeout-minutes` for builds of untrusted content and states the build is memory-bound for very large corpora. Backlog: build-wide estimate total or streaming collection | No (limitation) |
| O-3 | Per-document transient peak about 600 MiB at the S1 limits | S1 calibration; parsing is sequential, so it does not multiply | Documented limitation. The S5 guide states the measured peak (about 600 MiB per document at the limits, so a Node heap of about 1 GiB or more for content near the limits) and how to raise the heap (`--max-old-space-size`). It makes no claim about runners' default heap sizes (amended, V-13: that remark was an assumption). No new limit | No (limitation) |
| O-4 | Bundle headroom | CI on `8bcd3a8`, gzip 9: worker 21,696 / 22,000 (304 B); fallback 20,842 / 21,500 (658 B); client initial 6,356 / 6,750 (394 B); consumer initial 6,359 / 6,750 (391 B) | No runtime or core change before v0.1 except fixes. Any fix must fit the unchanged budgets, and an overrun needs a separate review (TD-31). Budget review after v0.1 with browser evidence | No (constraint) |
| O-5 | F-5 performance blocker criteria (TD-31 open item 6) | Proposed: functional failures block; keystroke goals are recorded | **Confirmed 2026-12-25 (amendment 2):** functional failures block the release; performance measurements are reported separately | Decided |
| O-6 | Blockers found by this audit | Section 1 | Private reporting (M-1); namespace (M-3, S3-D7); first-publication authorization (S3-D6); environment (M-5); release workflow on `main` before any dispatch (merge) | **Yes** |

## 13. Risks

| ID | Risk | Likelihood / impact | Mitigation |
| --- | --- | --- | --- |
| R-1 | The registry drops a staged version's provenance on approval (U-1, narrowed: the client attaches it, [Source]) | Unknown / medium (TD-19 wants provenance) | `--provenance` makes generation itself fail loudly (V-2). The complete verification before approval, once implemented, shows that it was generated for the exact bytes, but not that the registry keeps it (amendment 3). `release-verify.yml` checks that after approval. If it is missing, `0.1.0` lacks it permanently: deprecate where appropriate and release a correction. A corrective path outside staging needs a separate approval |
| R-2 | Provenance silently skipped by npm's automatic detection | Closed by V-2 (was: tarball behaviour, now verified in the source [S1, S3]) | Explicit `--provenance --access public`. The rehearsal cannot exercise it, because a dry run stops before provenance (amendment 3); the first `stage` run does |
| R-3 | `yoursearch` is rejected as too similar to an existing name | Low / high (a rename touches config file name, directory, handshake, CSS prefixes; review section 3.1) | Surfaces at bootstrap phase A, which can run right after the org exists, long before the release (V-1). Rename only by a new D-2 decision |
| R-4 | `@yoursearch` cannot be created as an org | Low / high | Surfaces at M-3. Fallback scope needs a new decision |
| R-5 | A trusted publisher config expires (2 days) before its first publish | Medium / low | Configure trust on release day after the dry run; finish the stage run **and** the approval within 2 days, since it is undocumented which one counts (V-4); re-create if expired |
| R-6 | Token-based fallbacks disappear (January 2027) | Certain / low | The recommended path uses no token |
| R-7 | `release.yml` cannot run before the merge | Certain / medium | CI `packages` job and unit tests cover its checks. First dispatch is a dry run on `main` |
| R-8 | Action major upgrades change behaviour (checkout v4 to v7, artifacts v4 to v7/v8, cache v4 to v6, setup-node v4 to v7, pnpm action v4 to v6) | Medium / medium | Read each release note at implementation. The CI run plus a determinism-report comparison validates. Revert to the newest compatible major if needed |
| R-9 | macOS full-tier capacity delays the release gate | Known / low | Dispatch in the IST morning (TD-27) |
| R-10 | Self-approval is not four-eyes review | Certain / accepted | Single maintainer. The environment approval is a deliberate action, and npm 2FA approval adds a second factor |
| R-11 | Batch approval is not yet available on the account | Possible / low | Approve seven versions one by one |
| R-12 | `pnpm audit` registry errors fail the release job | Possible / low | Re-run the job; not in per-push CI |
| R-13 | npm docs conflict (scoped access default; one vs 10 trusted publishers per package) | Known / low | Explicit `--access public`; one publisher per package is enough |
| R-14 | Bundled npm in the pinned Node 24 is below 11.15.0 | Low / low | The job asserts the version and fails. npm is not upgraded from the registry inside the publish job |
| R-15 | A product version ships from a laptop through a bootstrap slip (approving a local staging, or a session `npm publish`) | Low / high (permanent: npm versions cannot be reused) | V-1: the local stagings are code-free placeholders at `0.0.0-bootstrap.0` under `bootstrap`; short sessions with `npm logout` (V-3); `verify-staged.ts` before every approval (V-12) |
| R-16 | Single maintainer: one compromised account defeats both human gates | Low / high | Security-key 2FA on GitHub and npm, offline recovery codes, org 2FA requirement (M-0, V-10) |
| R-17 | Tampering with the `release-tarballs` artifact as a whole (tarballs and `SHA256SUMS` together) | Low / high | Checksums passed as job outputs and recorded in the log and job summary, compared in `publish` and out of band (V-5, V-12, amendment 3); registry integrity compared afterwards |
| R-18 | The first `stage` run fails, because OIDC, trust, provenance, and staging cannot be rehearsed (amendment 3) | Medium / low (nothing is live) | Reject what was staged, fix, and apply the retag rule (section 6.3). Watch the 2-day trust window |
| R-19 | The transparency log is unavailable, or a new npm version changes the statement layout, so valid stagings cannot be verified (amendment 3) | Low / low | The check fails closed. Retry, or update the script and its tests; never approve without the evidence |
| R-20 | The complete attestation verifier takes longer than expected, needs a dependency that is not approved, or does not work on staged packages (U-14, U-15; amendment 3) | Medium / medium (delays the release) | Settle U-15 first. Approval stays blocked; the check is never reduced to the partial test of section 5, item 19 |
| R-21 | **P2.** Replay of older, still valid Sigstore metadata is not noticed, because the TUF check keeps no state between runs (section 19.8) | Low / medium (a revoked Sigstore key could stay trusted for a time) | Signatures, versions within one run, and expiry dates are checked, which limits the time. Documented as a P2 risk of the initial release; **accepted by the maintainer on 2026-12-31 for the first release.** Persistent rollback protection is planned as later hardening |

## 14. Unresolved Questions

| ID | Question | Settled by |
| --- | --- | --- |
| U-1 | *Narrowed again (amendment 3):* does the registry keep a staged version's provenance through approval and serve it afterwards? Whether npm shows it **before** approval no longer matters: the complete attestation verification (section 6.7, still to be implemented) replaces that rule | First release, `release-verify.yml`. If not: release verification failure (section 6.11). *Updated 2026-12-26:* now `verify-published.ts` (section 19.7), as part of U-16 |
| U-2 | *Closed for the client (V-13):* `npm stage publish` accepts a tarball path and uses the same provenance code ([Source] [S1]; [N4]). Remaining only: confirm the bundled npm 11.x CLI help at implementation | Implementation |
| U-3 | After the bootstrap stagings are rejected, does the `0.0.0-stage` placeholder remain, and with which dist-tag until `0.1.0` is approved? (The phase B order does not depend on it) | Bootstrap phase B (M-10). *Updated 2026-12-26:* recorded there, before the approval, as an item of gate A. The answer blocks nothing |
| U-4 | Is the `@yoursearch` scope free? | M-3 |
| U-5 | Does `yoursearch` pass npm's similarity check? | M-10 |
| U-6 | Are the SHA-pin policy and the event-policy section available on personal repositories? (Lockfile enforcement: not needed, S3-D13 deferred) | M-4 (the setting is visible or not) |
| U-7 | Does an owner bypass work in a personal repository's tag ruleset? The retag rule also depends on it (amendment 3) | M-6 |
| U-8 | Can a job with only `id-token: write` download its run's artifacts? | `rehearsal` job (dry run on `main`) |
| U-9 | How long does an unapproved staged version last? | npm docs or support; not needed for the plan |
| U-10 | O-1 and O-5 decisions | *Resolved 2026-12-25 (amendment 2):* O-1 option B, O-5 confirmed (TD-31) |
| U-11 | What counts as the "first successful publish" for the 2-day trust expiry: a staged publish, or its approval? (V-4) *Added 2026-12-26:* does an expiry affect versions that are already staged? | npm docs or support; the plan assumes approval, and assumes nothing about the second question |
| U-12 | Does the pin-enforcement setting accept the local reusable workflow call? (V-11) GitHub documents that reusable workflows may be referenced by tag, but says nothing about local calls | A CI run with the setting on, during M-4 (a) (amendment 3). *Answered 2026-12-29:* yes (full run 52600735340 on `main`) |
| U-13 | Can the `verify` job's token (`contents: read`, `actions: read`) read the environment's protection rules? (amendment 3) | The first dry run after M-5. If not, the check is manual: section 6.9, phase B step 1 |
| U-14 | **Gate, open (amendment 3).** Does the complete attestation verification work for these seven packages? So far only digest binding was tried, on one published, unscoped package released from a branch. Scoped names, a tag, staged tarballs, and the full verification are untested | The first `stage` run, with the complete verifier. No approval before it passes for all seven. *Still open after the implementation (section 19.3) and after the further review (section 19.8)* |
| U-15 | **Gate, open (amendment 3).** How does the verifier check the inclusion proof, the certificate chain, and the identity? Candidates: the Sigstore code bundled with npm, a development dependency, or an own implementation. The bundled copy is internal to npm and must not be assumed reusable: its API, versioning, and supportability have to be verified first. TD-31 D-12 admits only `@changesets/cli` for S3 | Before the verifier is written in S3. **Any dependency needs a separate maintainer approval** and an admission record. No approval of a staged package while this is open. *Status (section 19.3):* an own implementation without a dependency exists; the gate stays open until the maintainer accepts it. *Conditions for closing it: section 19.8. What only an approval can show was moved to U-16 on 2026-12-26 (section 19.10)* |
| U-16 | **Gate after the approval, open (added 2026-12-26, split off from U-15).** Does npm publish exactly what was staged, checked, and authorized: the same bytes, with the expected provenance (U-1), and with no staging left? | The first controlled approval, with `verify-published.ts` passing for all seven. No test and no simulated answer can close it. It blocks the completion of the release, not the approval (section 19.10) |

## 15. Explicit Non-Goals

- No package is published by S3, and no RC is published in v0.1 (TD-31 D-6). No npm token, secret, or credential is created at any point of this plan.
- No direct `npm publish` of a release without a separate maintainer approval (amendments 2 and 3).
- No new dependency for the attestation verifier without a separate maintainer approval, and no approval of a staged package on partial evidence (amendment 3).
- No `changesets/action`, version-PR bot, or `changeset publish` / `changeset git-tag`.
- No GitHub Pages workflow (S5), and no consumer-journey browser lanes or Vite dev-server test (S4). S3 adds only the Node-level `packages` job.
- No Dependabot for npm, no Renovate, no workflow lockfile, no GitHub artifact attestations, no dependency-review action, no `CODEOWNERS`. No workflow linter dependency (actionlint, zizmor) under the admission policy for v0.1.
- No change to budgets, limits, or TD-27 tiers, and no macOS in PR runs. No cumulative build-work limit, and no change to the seven manifests or package sources.
- Nothing from the older portfolio repository is used.

## 16. Decision Table

| ID | Decision | Recommendation | Rationale | Evidence | Maintainer decision (amendments 2 and 3) |
| --- | --- | --- | --- | --- | --- |
| S3-D1 | Versioning tool and configuration | Changesets v3, `@changesets/cli` **3.2.0** exact; `fixed` group of the seven; `access: public`; `baseBranch: main`; default changelog; `privatePackages` off; local `version-packages` script that also runs `generate-versions.ts` | TD-19 and D-5; v3 avoids the peer-to-major trap; default changelog needs no token | [C1, C2, C4, C5, C7]; [Repo] section 3.2 | **Approved** (amendment 3) |
| S3-D2 | Role of Changesets in publishing | Versioning and changelogs only. Never `changeset publish` or `git-tag` | `publish` publishes any unpublished version (0.0.0 risk), creates seven tags, and packs from source rather than the checked tarballs | [C1, C5] | **Approved** (amendment 3), with the wider command test (V-7) |
| S3-D3 | Tagging | One annotated `v<version>` tag by the maintainer on the merged release commit; tag ruleset; GitHub Release by the maintainer; the tag may be recreated only under the retag rule (section 6.3) | D-5 one tag; Changesets cannot produce it | [C1, C5]; [G11, G15] | **Approved** (amendment 3), with the retag rule |
| S3-D4 | Publishing mechanism | Pack once with pnpm in `verify`; check those tarballs; checksum them (job outputs, log, job summary, and artifact; V-5, amendment 3); publish them with the npm CLI as `npm stage publish --provenance --access public <tarball>`, iterating the explicit seven names (V-2, V-6); compare registry integrity afterwards | The published bytes are the tested bytes; npm CLI is the reference for trusted and staged publishing; tarball specs and integrity over the tarball bytes are verified in the source; explicit provenance fails loudly instead of silently | [P1 to P3, N1, N11]; [Source] [S1 to S3]; [Repo] `check-packages` | **Approved** (amendment 3), with the amended digest, rehearsal, and recovery rules |
| S3-D5 | Staged publishing for every release | Trusted publishers allow staging only; CI stages; the maintainer runs `verify-staged.ts` (V-12) and approves on npmjs.com with 2FA. Fallback if the registry drops staged provenance (U-1): direct `npm publish --provenance` from the protected job | npm recommends staging-only configs; adds a 2FA human gate; survives the 2027 token change | [N1, N3, N4, N7, N10] | **Approved** (amendment 2) as the standard method, **without** the fallback, which needs a separate approval. Pre-approval provenance rule: amendment 3; approval is blocked until the complete verifier is implemented and tested |
| S3-D6 | First-publication path | Amended (V-1): the two-phase bootstrap of section 6.9. Phase A, right after the org: local `npm stage publish` of seven **code-free placeholders** at `0.0.0-bootstrap.0` under tag `bootstrap` (2FA session, no token), then `npm logout`. Phase B, release day: `npm trust` (stage only), reject the placeholders, OIDC stage run, `verify-staged.ts`, approval, all within 2 days (V-4), with session hygiene (V-3) | Trusted publishing cannot create packages; no product code is staged from a laptop, so no slip can ship `0.1.0` without provenance; names are claimed and a similarity rejection surfaces early; no token | [N2, N3, N4, N5, C3] | Phase A approved in principle (amendment 2). **Not authorized:** phase A and the trusted-publisher setup each need a separate authorization |
| S3-D7 | Namespace verification and reservation | The maintainer creates the free npm org `yoursearch` (2FA). The unscoped name is created by the bootstrap | The scope can only be verified and reserved by creating it; D-2 currently says no org yet | [N13, N14]; [Repo] 404s | Decided in timing only (amendment 2): before the merge to `main`. **Not authorized** |
| S3-D8 | Release trigger and environment | `workflow_dispatch` only, `mode` dry-run (default) or stage; environment `npm-publish`: tag rule `v*`, maintainer as reviewer, Prevent self-review off, admin bypass off, no wait timer, no secrets | Deliberate dispatch plus approval; tags limit the publishable refs; self-review would lock out the sole maintainer | [G7, G8] | **Approved** (amendment 3); the environment must be protected before any trust configuration |
| S3-D9 | Release preconditions | Preflight (tag = version, on `main`, lockstep, changelog, no pre mode); successful full CI on the exact release commit; licence check; `pnpm audit --prod --audit-level high`; `check-packages`; Node 22.18.0 and 26 CLI lanes; no caches in release jobs | TD-27 G-1, G-6; C-4, C-5; D-13 | [Repo]; review section 12 | **Confirmed in full** (amendment 3); audit policy since amendment 2 |
| S3-D10 | Post-publication verification | Separate `release-verify.yml` with inputs `version` and `release_run_id` (V-8): integrity against that run's recorded values, exact ranges, valid provenance for all seven (digest, repository, workflow, tag, commit; amendment 3), `latest`, `npm audit signatures`, registry CLI smoke; GitHub Release by hand | Versions go live only after the npm approval; no workflow needs write access | [N1, N11] | **Approved** (amendment 3), with required provenance and the release-age exemption |
| S3-D11 | CI hardening | SHA pins at current majors (section 7.1) with comments, after reading each upgraded action's release notes; explicit job permissions; timeouts; no `pull_request_target`; release jobs cacheless; pin enforcement enabled after the merge, with a CI run to confirm that the local reusable call is accepted (V-11, amendment 3) | C-11 and A-10; removes the Node 20 warnings; cache-poisoning guidance | [G1, G3, G16]; [Repo] annotation | **Approved** (amendment 3); a full CI run on the S3 head is required |
| S3-D12 | CI integration of the S2 checks | `check-licenses` in the Linux Node 24 test job; new `packages (ubuntu-latest, Node 24)` job with `build:publish` + `check-packages`, both tiers | Catches packaging regressions on every PR; S2 placed the packed check in S4, and S3 moves it earlier because the release depends on it | [Repo] section 3.4 | **Approved, changed** (amendment 2): `--contents-only` in CI, the full check in release validation |
| S3-D13 | Workflow lockfile | Not in v0.1; SHA pins + the pin-enforcement setting | Needs the `gh` extension, personal coverage unclear, reusable calls unlocked | [G4] | **Approved** (amendment 3): deferred past v0.1 |
| S3-D14 | Automated updates | Dependabot for `github-actions` only (weekly, grouped, 7-day cooldown); npm ecosystem deferred | SHA pins need maintenance; npm updates conflict with the age rule and the TS hold | [G12]; review C-12 | **Approved** (amendment 2) |
| S3-D15 | Dependency review and artifact attestations | Not in v0.1 | Licence and audit checks plus npm provenance cover the release; fewer moving parts. An attestation made in `verify` would also give `id-token: write` to a job that runs repository code | [G13, G14] | **Approved** (amendment 3): deferred past v0.1. A report-only audit of development dependencies may be added at implementation; it never blocks |
| S3-D16 | Release candidates | RC = the merged version-PR commit on `main` with the full CI tier and a `release.yml` dry run on that commit (amendment 3); nothing published; no `v*-rc` tags | D-6; npm requires an explicit `--tag` for prereleases (V-9; the "first publication takes `latest`" remark is from the Changesets guide, not npm) | [N4]; [C6]; TD-31 | **Approved** (amendment 3) |
| S3-D17 | Version PR | Local procedure on `release/v<version>`, PR to `main`, CI preflight; no bot; merges to `main` frozen from the version PR until the tag is pushed (amendment 3) | D-5 local versioning; avoids write-permission workflows | [C6]; [G2] | **Approved** (amendment 3), with the merge freeze |
| S3-D18 | Documentation | `RELEASING.md` (runbook with account prerequisites V-10 and session hygiene V-3, rollback C-10); `SECURITY.md` supported versions and provenance check (C-3); TD-19, TD-31, SECURITY 2.11 updates | Review C-3 and C-10; TD-31 open items 2 and 3 answered | review section 5.C | **Approved** (amendment 3), with the additions of section 8 |
| S3-D19 | Account security and repository protections before the first release | M-0, M-1, M-4 to M-9 as in section 9 | Private reporting is a blocker; tag, branch, and release protections make the controls of section 6.10 effective | [G2, G7, G10, G11, G15]; [Repo] | **Approved** (amendment 3); the maintainer performs them in the order of section 16.2 |
| S3-D20 | Outstanding engineering items | O-1 and O-5 decided before the RC; O-2 and O-3 documented limitations in the S5 guide; O-4 change freeze within unchanged budgets | Section 12 | [Repo]; SECURITY section 2.4, 3.4 | O-1 and O-5 decided (amendment 2). O-2 to O-4 stand as recorded in section 12, with no separate decision |

### 16.1 Maintainer Decisions (2026-12-25, amendment 2)

Recorded in [TD-31](../TECHNICAL_DECISIONS.md) ("M5 S3 decisions") and the review's section 8.1. Where a decision differs from the proposal, the text of the affected sections was amended (section 18, amendment 2). The table above now shows the outcome of each decision.

| Decision | Outcome |
| --- | --- |
| S3 implementation | To be authorized after a final decision review; **not authorized** |
| S3-D7 (organization) | Deferred until the maintainer is ready, but created before `milestone/m5-release` merges to `main` |
| S3-D6 (bootstrap) | Phase A approved in principle; authorized separately after the organization exists, before the merge to `main` |
| S3-D5 (staged publishing) | Adopted as the standard release method. **The direct-publish fallback is not pre-authorized** and needs a separate approval |
| V-2 (provenance) | Mandatory; fail if missing. *The approval rule of this amendment (attestation visible in npm before approval) is replaced by section 16.2, item 1* |
| S3-D9 (audit) | Block high and critical; an advisory without a fix passes only as a documented exception (reason, review date) |
| S3-D12 (CI package checks) | **Changed:** `--contents-only` on PRs and pushes; the full consumer installation only in release validation |
| Merge to `main` | After S6, at RC readiness |
| S3-D14 (Dependabot) | Adopted: weekly GitHub Actions updates only |
| S3-D20, O-1 | Option B: capacity in index bytes; the existing 10,000-document corpus as a diagnostic (TD-31 D-9 amended) |
| S3-D20, O-5 | F-5 confirmed: functional failures block; performance is reported separately |

Not decided in that round: S3-D1 to S3-D4, S3-D8, S3-D10, S3-D11, S3-D13, and S3-D15 to S3-D19, and S3-D9 beyond its audit policy. All were decided in the final decision review (section 16.2).

### 16.2 Final Maintainer Decisions (2026-12-25, amendment 3)

Recorded in TD-31 ("M5 S3 final decisions") and the review's section 8.2.

1. **Provenance (S3-D4, S3-D5, S3-D10).** Before approval, all seven staged packages need a valid signed attestation in the Sigstore transparency log, verified for the exact tarball digest, repository, release workflow, tag, and commit. This needs successful cryptographic verification of the inclusion proof, signature, certificate chain, issuer, and expected workflow identity. Missing or invalid evidence blocks approval, and approval stays blocked until the complete verifier is implemented and tested. What exists today is partial evidence of digest binding (section 5, item 19). **The first staged release is a verification-only gate:** it stays unapproved until all seven packages pass, and neither successful staging nor a visible attestation is sufficient. After approval, the registry must still associate the provenance with each package, and it must pass the same complete cryptographic verification. If it does not, that is a release verification failure, never waived silently: deprecation where appropriate, and a corrective release (sections 6.7, 6.8, 6.11).
2. **Retag rule (S3-D3).** Section 6.3.
3. **S3-D1, D2, D4, D8, D10, D11, D13, D15 to D19** approved with the amendments and safeguards of the final decision brief, folded into the sections above.
4. **S3-D9 confirmed in full:** the preflight checks the release prerequisites; full CI passes on the exact release commit; Node 22.18.0 and Node 26 are validated; release jobs use no caches; high and critical advisories in production dependencies block the release unless an explicitly documented exception is approved.
5. **Preserved:** Changesets never publishes or creates tags. Direct publishing is not pre-authorized.

**Order of the protections (S3-D19):**

| When | Actions |
| --- | --- |
| Now | M-0 account security, M-1 private vulnerability reporting, M-4 (b) to (d) |
| With Dependabot | M-9 dependency graph |
| After the merge to `main` | M-4 (a) pin enforcement, M-7 branch ruleset |
| Before tagging | M-5 environment, M-6 tag ruleset |
| Before the GitHub Release | M-8 release immutability |

**Dependencies between the decisions:**

- S3-D1 -> D17 -> D16 -> D3 -> D4 -> D10: each step relies on evidence from the exact commit of the step before.
- S3-D8 and M-5 -> trusted publishers (M-11) -> D4: the environment is protected before trust exists.
- S3-D11 -> M-4 (a): the pinned workflows reach `main` first, or CI there fails.
- U-15 -> the complete verifier and its tests -> U-14 on the first `stage` run -> the approval (M-12): each is a gate for the next. *Updated (section 19.8):* the first `stage` run now also comes before the acceptance of U-15, with a candidate pin. Both gates still come before the approval. *Updated (section 19.10):* U-16 comes after the approval and before the release is complete.
- S3-D10 -> S3-D5: if the registry drops staged provenance, a corrective release through staging would lose it too, and the direct-publish alternative needs its own approval.

**Still separately unauthorized:** S3 implementation; the npm organization (M-3); bootstrap phase A (M-10); the trusted-publisher setup (M-11). Publication needs the release-day approvals (M-12).

## 17. Sources (all accessed 2026-12-25)

**npm**

- [N1] npm Docs, Trusted publishing for npm packages: https://docs.npmjs.com/trusted-publishers
- [N2] npm Docs, `npm trust` (v12): https://docs.npmjs.com/cli/v12/commands/npm-trust
- [N3] npm Docs, Staged publishing: https://docs.npmjs.com/staged-publishing
- [N4] npm Docs, `npm stage` (v12): https://docs.npmjs.com/cli/v12/commands/npm-stage
- [N5] GitHub Changelog, 2026-10-02, npm staged publishing now supports creating new packages: https://github.blog/changelog/2026-10-02-npm-staged-publishing-now-supports-creating-new-packages/
- [N6] GitHub Changelog, 2026-10-02, Unvalidated npm trusted publishing configurations now expire: https://github.blog/changelog/2026-10-02-unvalidated-npm-trusted-publishing-configurations-now-expire/
- [N7] GitHub Changelog, 2026-09-03, Multiple trusted publishing configurations for npm: https://github.blog/changelog/2026-09-03-multiple-trusted-publishing-configurations-for-npm/
- [N8] GitHub Changelog, 2026-11-30, npm batch approval for staged packages: https://github.blog/changelog/2026-11-30-npm-batch-approval-releases-for-staged-packages/
- [N9] npm Docs, About access tokens: https://docs.npmjs.com/about-access-tokens
- [N10] GitHub Changelog, 2026-07-08, npm install-time security and granular token bypass-2FA deprecation: https://github.blog/changelog/2026-07-08-npm-install-time-security-and-gat-bypass2fa-deprecation/ ; and 2025-11-05, classic token creation disabled: https://github.blog/changelog/2025-11-05-npm-security-update-classic-token-creation-disabled-and-granular-token-changes/
- [N11] npm Docs, `npm publish` (v12): https://docs.npmjs.com/cli/v12/commands/npm-publish
- [N12] npm Docs, Creating and publishing scoped public packages: https://docs.npmjs.com/creating-and-publishing-scoped-public-packages
- [N13] npm Docs, About scopes: https://docs.npmjs.com/about-scopes ; Creating an organization: https://docs.npmjs.com/creating-an-organization
- [N14] npm Docs, Package name guidelines: https://docs.npmjs.com/package-name-guidelines ; package.json `name`: https://docs.npmjs.com/cli/v12/configuring-npm/package-json ; npm blog (2017), New package moniker rules: https://blog.npmjs.org/post/168978377570/new-package-moniker-rules
- [N15] npm Docs, Requiring 2FA for package publishing and settings modification: https://docs.npmjs.com/requiring-2fa-for-package-publishing-and-settings-modification
- [N16] npm Docs, Configuring two-factor authentication: https://docs.npmjs.com/configuring-two-factor-authentication
- [N17] npm Docs, `npm access`: https://docs.npmjs.com/cli/v12/commands/npm-access ; `npm org`: https://docs.npmjs.com/cli/v12/commands/npm-org
- [N18] npm registry (read-only GETs): https://registry.npmjs.org/ (package documents, `/-/v1/search`, `@changesets/cli`, `npm/latest`)

**pnpm**

- [P1] pnpm Docs, `pnpm publish`: https://pnpm.io/cli/publish
- [P2] pnpm releases: https://github.com/pnpm/pnpm/releases/tag/v11.0.0 , /v11.0.7 , /v11.0.9 , /v11.1.3
- [P3] pnpm Docs, Workspaces: https://pnpm.io/workspaces ; Catalogs: https://pnpm.io/catalogs

**Changesets**

- [C1] Changesets guide, CLI: https://changesets.dev/guide/cli (source `docs/guide/cli.md` in https://github.com/changesets/changesets)
- [C2] Changesets guide, Config, Fixed packages, Linked packages: https://changesets.dev/guide/config , /guide/fixed-packages , /guide/linked-packages
- [C3] Changesets guide, Versioning and publishing: https://changesets.dev/guide/versioning-and-publishing
- [C4] `@changesets/cli` CHANGELOG: https://github.com/changesets/changesets/blob/main/packages/cli/CHANGELOG.md
- [C5] Source: `packages/cli/src/utils/gitTags.ts`, `commands/publish-plan/getPublishPlan.ts`, `commands/publish/getPublishTool.ts`, `lib/pnpm.ts`; `packages/apply-release-plan/src/version-package.ts`; `packages/assemble-release-plan/src/determine-dependents.ts` (https://github.com/changesets/changesets)
- [C6] Changesets guide, Prereleases and Automating: https://changesets.dev/guide/prereleases , /guide/automating ; changesets/action README: https://github.com/changesets/action
- [C7] npm registry, `@changesets/cli`: https://registry.npmjs.org/@changesets/cli

**GitHub**

- [G1] Secure use reference: https://docs.github.com/en/actions/reference/security/secure-use
- [G2] Managing GitHub Actions settings for a repository: https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository
- [G3] GitHub Changelog, 2025-08-15, Actions policy supports blocking and SHA pinning: https://github.blog/changelog/2025-08-15-github-actions-policy-now-supports-blocking-and-sha-pinning-actions/
- [G4] Workflow dependency lockfiles: https://docs.github.com/en/actions/concepts/security/workflow-dependency-lockfiles ; Changelog 2026-10-28: https://github.blog/changelog/2026-10-28-github-actions-workflow-lockfiles-are-generally-available
- [G5] Workflow syntax (`permissions`): https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax
- [G6] OpenID Connect reference: https://docs.github.com/en/actions/reference/security/oidc
- [G7] Managing environments for deployment: https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments ; Deployments and environments: https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments
- [G8] Events that trigger workflows: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows ; Manually running a workflow: https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow
- [G9] GitHub Changelog, 2025-11-07, `pull_request_target` and environment branch protection changes: https://github.blog/changelog/2025-11-07-actions-pull_request_target-and-environment-branch-protections-changes/ ; 2026-11-02, `pull_request_target` blocked by default: https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2 ; 2026-06-18, control who and what triggers workflows: https://github.blog/changelog/2026-06-18-control-who-and-what-triggers-github-actions-workflows/
- [G10] Configuring private vulnerability reporting for a repository: https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/configure-vulnerability-reporting/configuring-private-vulnerability-reporting-for-a-repository
- [G11] Rulesets: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets , /creating-rulesets-for-a-repository , /available-rules-for-rulesets ; tag protection sunset: https://github.blog/changelog/2024-05-29-sunset-notice-tag-protections
- [G12] Dependabot options reference: https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference ; Supported ecosystems: https://docs.github.com/en/code-security/reference/supply-chain-security/supported-ecosystems-and-repositories ; Keeping actions up to date: https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/secure-your-dependencies/keeping-your-actions-up-to-date-with-dependabot
- [G13] About dependency review: https://docs.github.com/en/code-security/concepts/supply-chain-security/about-dependency-review
- [G14] Artifact attestations: https://docs.github.com/en/actions/concepts/security/artifact-attestations ; https://github.com/actions/attest-build-provenance
- [G15] Immutable releases: https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases
- [G16] Dependency caching reference: https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching ; Changelog 2026-06-26 (read-only cache for untrusted triggers) and 2026-09-10 (`cache-mode`), seen as search results only
- [G17] `actions/checkout` README and `action.yml`: https://github.com/actions/checkout ; `actions/setup-node` `action.yml` at the pinned SHA (inputs `cache`, `package-manager-cache`)

**Repository and public APIs (read-only, 2026-12-25):** `https://api.github.com/repos/Mahipkaushal/yoursearch` (repository, `branches/main`, `environments`, `rulesets`, `private-vulnerability-reporting`, run 51761857323 and check-run annotations); `git ls-remote` on the six action repositories; their `releases/tags/<tag>` API entries and `action.yml` files at the pinned SHAs.

**npm CLI source (added by the amendment, V-13; branch `latest` of https://github.com/npm/cli, version 12.2.3)**

- [S1] `lib/commands/stage/publish.js` (`class StagePublish extends Publish`) and `lib/commands/publish.js` (tarball specs, scripts only for directory specs, the stage branch): https://github.com/npm/cli/blob/latest/lib/commands/publish.js
- [S2] `lib/utils/oidc.js` (automatic provenance enablement: `repository_visibility === 'public'` and `libaccess.getVisibility`; errors logged as "Failed to set provenance"): https://github.com/npm/cli/blob/latest/lib/utils/oidc.js
- [S3] `workspaces/libnpmpublish/lib/publish.js` (integrity over the tarball bytes, the provenance bundle, the stage route, `access: public` for provenance on new packages) and `workspaces/libnpmpack/lib/index.js`: https://github.com/npm/cli/blob/latest/workspaces/libnpmpublish/lib/publish.js
- [S4] `lib/trust-cmd.js` and `lib/commands/trust/github.js` (permission flags, checked claims; amendment 3): https://github.com/npm/cli/blob/latest/lib/trust-cmd.js
- [S5] `lib/utils/verify-signatures.js` (`npm audit signatures`; amendment 3): https://github.com/npm/cli/blob/latest/lib/utils/verify-signatures.js
- [S6] `workspaces/libnpmpublish/lib/provenance.js` (statement layout; the same file at tag `v11.21.3` is identical; amendment 3): https://github.com/npm/cli/blob/latest/workspaces/libnpmpublish/lib/provenance.js ; the log entry read for the partial test of section 5, item 19 (its inclusion proof and certificate chain were not verified): https://rekor.sigstore.dev/api/v1/log/entries?logIndex=4424130414
- [N4] also covers the `npm-stage` documentation source: https://github.com/npm/cli/blob/latest/docs/lib/content/commands/npm-stage.md

## 18. Amendment Log (2026-12-25)

On 2026-12-25 the maintainer approved folding revisions V-1 to V-13 of the [S3 review](./M5_S3_REVIEW_FINDINGS.md) (its section 7) into this plan, edited in place.

- **Recommendations only.** No decision of the review's section 8 was taken by this amendment. S3 implementation, the npm organization (S3-D7), and the bootstrap (S3-D6) remain unauthorized.
- **Unchanged:** the "Maintainer approval" column of section 16.
- **Validation evidence added:** full CI run 51771609195 passed on `c3e3f99`, covering all M5 code through S2 (review section 2.6).

| Revision | Change | Sections changed |
| --- | --- | --- |
| V-1 | Bootstrap with code-free placeholder tarballs at `0.0.0-bootstrap.0` under tag `bootstrap`, in phase A right after the org exists; reject them on release day after configuring trust; new `scripts/make-bootstrap-tarballs.ts`. The original release-day bootstrap with the real tarballs is kept as superseded option (a') | 1 (item 1), 4.2, 6.1, 6.9, 8, 9 (M-10), 11, 13 (R-3, R-15), 16 (S3-D6) |
| V-2 | The publish command passes `--provenance --access public` explicitly; a provenance failure fails the job | 1 (item 2), 4.1 (row 9), 6.1, 6.7, 7.2, 11, 13 (R-1, R-2), 16 (S3-D4, S3-D5) |
| V-3 | Session hygiene: web login with a security key, `npm stage list` checks, `npm logout` after each session, no token in `~/.npmrc` | 6.9, 6.10 (item 9), 8 (`RELEASING.md`), 13 (R-15), 16 (S3-D6, S3-D18) |
| V-4 | The stage run **and** the approval finish within 2 days of creating the trust relationships, which are created on release day after the dry run | 4.1 (row 6), 6.9, 9 (M-11), 13 (R-5), 14 (U-11) |
| V-5 | `verify` also writes the SHA-256 and sha512 values into the job summary; the bootstrap, the pre-approval check, and the verification compare against those | 6.1, 6.6 (step 9), 6.9, 7.2, 13 (R-17), 16 (S3-D4) |
| V-6 | The publish loop iterates the explicit seven names in dependency order, maps each to exactly one tarball, and fails on a missing or extra file | 6.7, 6.10 (item 7), 11, 16 (S3-D4) |
| V-7 | A workflow test forbids publish commands outside the publish job and in package scripts | 6.10 (item 8), 7.2, 8 (`workflows.test.ts`), 11 |
| V-8 | `release-verify.yml` takes `release_run_id` with `version`, and checks that run | 6.1, 6.8, 8, 11, 16 (S3-D10) |
| V-9 | The RC rationale no longer relies on "a first publication always gets `latest`" (a Changesets statement); npm requires an explicit `--tag` for prereleases | 4.4, 6.6, 16 (S3-D16) |
| V-10 | Account prerequisites: security-key 2FA on GitHub and npm, offline recovery codes, org 2FA requirement, no other org members | 6.9, 8 (`RELEASING.md`), 9 (new M-0), 13 (R-16), 16 (S3-D18, S3-D19) |
| V-11 | Pin enforcement only after a branch run accepts the local reusable call; read the artifact actions' release notes for download changes | 5 (inferred item 7), 6.4, 9 (M-4), 10, 14 (U-12), 16 (S3-D11) |
| V-12 | New local `scripts/verify-staged.ts`: staged tarballs' sha512 against the recorded values, nothing else pending, before approval | 6.1, 6.7, 6.9, 7.2, 8, 9 (M-12), 11, 16 (S3-D5) |
| V-13 | Source evidence: tarball paths and shared provenance path for `npm stage publish` (U-2 closed for the client, U-1 narrowed to registry retention); version-index rule; the O-3 runner-heap claim removed | Evidence tags, 4.1 (row 9), 4.2, 5 (verified 15 to 17, inferred 6), 12 (O-3), 13 (R-1, R-2), 14 (U-1, U-2), 17 ([S1] to [S3]) |

### Amendment 2: maintainer decisions (2026-12-25)

The maintainer decided items 2 to 12 of the review's section 8. They are recorded in TD-31 ("M5 S3 decisions"), the review's section 8.1, and section 16.1 here, and the affected text is amended in place. **S3 implementation, the npm organization, and the bootstrap remain unauthorized.**

| Decision | Change in this plan | Sections changed |
| --- | --- | --- |
| Package checks: contents-only on PRs | The CI `packages` job runs `check-packages --contents-only`; the full installation runs in release validation only | 6.4 (item 5), 7.2, 16.1 |
| Provenance visible before approval | `verify-staged.ts` also checks that each staging's attestation is visible; approval only if it is; otherwise reject and decide again | 6.7, 6.9 (phase B steps 5 and 6), 7.2, 8, 9 (M-12), 14 (U-1), 16.1 |
| Direct-publish fallback needs separate approval | No longer approved together with S3-D5 | 6.7, 6.9, 16.1 |
| Audit exceptions documented | Exceptions through pnpm's audit ignore setting, recorded in TD-31 with a reason and a review date | 7.2, 8 (`pnpm-workspace.yaml` only if needed), 16.1 |
| Organization and phase A before the merge to `main` | Timing of M-3 and M-10 phase A | 6.9, 9 (M-3, M-10), 16.1 |
| O-1 option B; O-5 confirmed | Section 12 rows decided; U-10 resolved | 1 (item 8), 12, 14, 16.1 |
| Staged publishing standard; Dependabot weekly; merge after S6; S3 implementation after a final review | Confirmations of the existing recommendations | 16.1 |

### Amendment 3: final maintainer decisions (2026-12-25)

The maintainer decided all remaining S3 items after the final decision review, which also found the contradictions corrected here. Recorded in TD-31 ("M5 S3 final decisions"), the review's section 8.2, and section 16.2. **S3 implementation, the npm organization, bootstrap phase A, and the trusted-publisher setup each remain separately unauthorized.**

| Decision or correction | Change in this plan | Sections changed |
| --- | --- | --- |
| Provenance before approval | Complete cryptographic verification against the transparency log (inclusion proof, signature, certificate chain, issuer, workflow identity, tag, commit, digest) replaces "visible in npm" (amendment 2) | 1 (item 2), 5 (18, 19), 6.1, 6.7, 6.9, 7.2, 8, 9 (M-12), 11, 13 (R-1, R-19), 14 (U-1, U-14, U-15), 16 |
| First staged release | A verification-only gate until all seven packages pass the complete verification; the same standard applies before and after approval | 6.7, 6.8, 6.9, 16.2 |
| Status of the evidence | The experiment is recorded as partial evidence of digest binding on a published package, not as provenance verification. Approval is blocked until the complete verifier is implemented and tested; explicit test cases; U-14 and U-15 are open gates; no dependency without a separate approval | 1 (item 2), 5 (18, 19), 6.7, 6.9, 7.2, 8, 9 (M-12), 10, 11 (item 8), 13 (R-20), 14, 15, 16, 17 ([S6]) |
| Provenance after approval | Required for all seven, with signer checks; a failure needs deprecation where appropriate and a corrective release. `npm audit signatures` is no longer the authority, because it does not report missing provenance | 4.1 (row 9), 6.7, 6.8, 6.11, 7.2, 8, 11, 16 |
| Retag rule (S3-D3) | Conditions and repeated validation; "live" means at the version being released | 6.3, 6.11, 9 (M-6), 13 (R-18), 14 (U-7), 16 |
| Digest source (S3-D4) | `verify` job outputs are the reference inside `release.yml`; resolves the conflict between 6.6 and 6.8 | 6.1, 6.6, 6.7, 7.2, 13 (R-17), 16 |
| Rehearsal (S3-D4) | `npm stage publish --dry-run`; its limits stated | 5 (22), 6.6, 13 (R-2, R-18) |
| Partial staging and approval (S3-D4) | Recovery steps; approval order; batches are not atomic | 5 (21), 6.9, 6.11 |
| Dispatch and environment (S3-D8) | Corrected: a dispatch uses the selected ref's workflow file. The environment is protected before trust, and the preflight checks it | 5 (20, inferred 8), 6.6, 6.7, 6.9, 6.10, 7.2, 9 (M-5), 14 (U-13) |
| Release-age rule (S3-D10) | The seven names are exempt in `release-verify.yml`; a new release would otherwise fail its own check | 6.8, 8 |
| Release candidate (S3-D16) | The merged version-PR commit; earlier dry runs are pipeline checks | 1 (item 6), 6.1, 6.6, 11, 16 |
| Merge freeze (S3-D17) | From the version PR until the tag is pushed | 6.1, 6.5, 16 |
| Forbidden commands (V-7) | `npm stage publish`, `npm stage approve`, and `npm dist-tag` added | 6.10, 8, 11 |
| Trust command | `--allow-stage-publish` added; the command fails without it | 4.1 (row 3), 6.7, 6.9, 9 (M-10) |
| CI hardening (S3-D11) | Pin enforcement is tested with the setting on; full CI run on the S3 head | 5 (inferred 7), 9 (M-4), 10, 11, 14 (U-12), 16 |
| S3-D9 confirmed in full; the remaining decisions approved | Outcome column of the decision table | 16, 16.2 |
| Stale status | TD-31 open items 5 and 6 shown as decided; M-16 done | 3.6, 9 (M-16) |

## 19. Implementation Record (2026-12-25)

Authorized by the maintainer on 2026-12-25 as **S3 implementation only**: no npm organization, no bootstrap or placeholder publication, no trusted publisher, no change to GitHub settings, environments, rulesets, or protections, no release tag, no publication, and no Sigstore dependency. None of these was done.

### 19.1 What was built

| Part | Files | Notes |
| --- | --- | --- |
| Changesets | `.changeset/`, root scripts, `@changesets/cli` 3.2.0 | Section 6.2. Admission record in TD-31 |
| CI hardening | `ci.yml`, `ci-matrix.yml`, `.github/dependabot.yml` | SHA pins (each checked again against its tag, release notes read), job permissions, timeouts, the licence step, the `packages` job, the preflight on `release/*` |
| Release workflows | `release.yml`, `release-verify.yml` | Sections 6.6 to 6.8. Node 24.24.0 is pinned because it bundles npm 11.21.3 |
| Preflight | `scripts/release-preflight.ts` | Three modes; "pipeline check" or "release candidate" in a dry run |
| Provenance verifier | `scripts/provenance/` | Section 6.7, steps 1 to 5 |
| Checks before and after approval | `scripts/verify-staged.ts`, `scripts/verify-published.ts` | Both use the same verifier |
| Bootstrap tarballs | `scripts/make-bootstrap-tarballs.ts` | Only writes local files |
| Runbook and docs | `RELEASING.md`, `SECURITY.md`, `CONTRIBUTING.md`, and the documents of section 8 | |

**Differences from the plan:**

- The `publish` job writes a **stage record** (JSON: version, run, attempt, and the stage id and log index of each package) to its summary. `verify-staged.ts` needs it as well as the digests, and requires exactly these stage ids and this run attempt.
- `verify-staged.ts` uses `npm stage list` and `npm stage download`, not `npm stage view`: the downloaded bytes are what counts.
- Shared code is in `scripts/release-common.ts`. The tests of the bootstrap script are in `release-preflight.test.ts`, and those of both verification scripts in `release-verification.test.ts`.
- The steps that check the tarballs are written in the workflow itself, because the publish job has no checkout. A YAML anchor gives `rehearsal` and `publish` the same text.

### 19.2 The trusted root

The verifier needs to know which Sigstore logs and certificate authorities to trust. `scripts/provenance/trusted-root.json` is the `trusted_root.json` target of Sigstore's TUF repository, byte for byte (6,787 bytes, SHA-256 `6494e21ea73fa7ee769f85f57d5a3e6a08725eae1e38c755fc3517c9e6bc0b66`, targets version 14).

**Fingerprints of the two trust files** (added 2026-12-26). Both are part of the verifier commit, so its id fixes them:

| File in `scripts/provenance/` | What it is | SHA-256 |
| --- | --- | --- |
| `tuf-root.json` | The initial trust anchor for the repository's metadata: root version 16, 5,630 bytes, expires 2027-04-22T19:27:31Z | `27aea7e372aa7864065174f0661784fcf8b0e28b1dbfebeada31a0f1fb19167f` |
| `trusted-root.json` | The logs and certificate authorities that provenance is judged by | `6494e21ea73fa7ee769f85f57d5a3e6a08725eae1e38c755fc3517c9e6bc0b66` |

- **Comparison with other sources, by Claude Code on 2026-12-26:** both files equal those in Sigstore's GitHub repository `sigstore/root-signing`. `tuf-root.json` also equals `16.root.json` on Sigstore's download server, and `trusted-root.json` equals the copy in npm 11.21.3. That npm bundles metadata root 14, so it says nothing directly about version 16.
- **The independent comparison by the maintainer is pending** (`RELEASING.md`, "The verifier clone", step 3). The one above does not replace it.
- **After the expiry of version 16,** the scripts still work if Sigstore has published newer roots by then, because they follow those from the pinned one, and only the last one must not have expired.
- **Authentication:** once, on 2026-12-25, with the TUF client that npm bundles, which checks the repository's signatures. The file is identical to the copy embedded in npm. This was done by hand outside the repository; no script uses npm's code.
- **At run time:** the scripts compare the pinned hash with the one the repository names. A difference, or no answer, stops the verification. *Corrected (section 19.6):* the first version did not check the repository's signatures or expiry dates, and called that safe because the comparison can only block. That was too strong: old metadata could hide a revoked key. Both are checked now.
- **Limit:** if Sigstore rotates its keys, the file must be updated by a reviewed change before the next verification (`RELEASING.md`, "Updating the trusted root").

### 19.3 Gates and open questions

- **U-15: not closed** (also not after the security review and its fixes, section 19.6). The own implementation on `node:crypto` was the only candidate that the maintainer's restrictions allow. The maintainer still has to accept it, with the pinned trusted root, before any approval on npm.
- **U-14: not closed.** No staged package and no package of this project has been verified.
- U-1, U-3 to U-9, and U-11 to U-13 are unchanged.
- **New assumption:** the shape of npm's answer to `npm stage list --json` (`id`, `packageName`, `version`, `tag`), and the lines of `npm stage publish` that hold the stage id and the log index, were read in npm's source and never seen from the live service. If they differ, the check or the stage job fails; it cannot pass by mistake. Phase A would show the first of the two.

### 19.4 Validation on the development machine (Windows, Node 24)

| Check | Result |
| --- | --- |
| `pnpm run verify` parts (format, lint, typecheck, dependency boundaries, all Vitest suites) | Passed |
| `pnpm bundle-size`, `pnpm check-licenses` (119 production dependencies), `pnpm audit --prod --audit-level high` | Passed; no known vulnerabilities |
| Every case of the table in section 11 | Tested with a test certificate authority and test logs, plus two recorded public log entries. *Corrected (section 19.6):* each case had a test, but many of the checks behind the cases had none |
| Mutation test: 34 checks of the verifier disabled one at a time | The tests caught 33. The last (inclusion proof too short) now has its own test; the mutation run was not repeated. *Corrected (section 19.6):* **this was no evidence of completeness**, because the 34 were chosen by the author. In the security review, 28 of 30 other weakened checks went unnoticed |
| 25 published packages of other projects, each through the log and through the registry's bundle | 24 accepted, and each rejected after one bit of its digest was changed. The other, `semver`, was rejected as intended: a reusable workflow signed it. The expected identities were taken from the evidence itself, so this shows that the cryptography works on real entries, **not** that identities are checked; the tests above cover those |
| Comparison with the Sigstore code bundled with npm (outside the repository), 15 cases | The verifier accepted nothing that npm's code rejects. It is stricter in two cases |
| Trial versioning in a throwaway clone | Exactly seven packages at `0.1.0`, lockfile unchanged, preflight passed; all seven tarballs passed the full check and installation |
| The `rehearsal` steps on those tarballs with npm 11.21.3, `--dry-run`, and an unreachable registry | Passed; nothing was sent |
| Preflight against the real GitHub API | Accepted the full CI run on `c3e3f99`, found none for `494b361`, reported the missing environment |

**Not shown by any of this:**

- `release.yml` and `release-verify.yml` have never run on GitHub. They can be started only once they are on `main`.
- The identity-token exchange, provenance generation, and staging have never run.
- The Playwright suites were not run locally, because no package source changed. The CI `browsers` job runs them.
- Acceptance also needs a full CI run on the S3 head (section 11, item 6), which only the maintainer can start.

### 19.5 First full CI run on the S3 head, and the lint memory fix

Run [51819341286](https://github.com/Mahipkaushal/yoursearch/actions/runs/51819341286) (full tier, `1160f36`) **failed**, so it does not count for acceptance:

- **macOS, Node 22:** `pnpm lint` aborted with exit code 134. The job log was not readable without a login, so the cause is inferred: Node.js ran out of heap. Its default heap limit depends on the machine's memory, and the macOS runners have the least. On the development machine lint passed with a 2,048 MiB setting and ran out at 1,792 MiB, both on `1160f36` and on `c3e3f99`, before S3. So the margin was already thin.
- **macOS, Node 24:** cancelled, because GitHub assigned no runner. The determinism comparison was therefore skipped.
- All Linux and Windows jobs, `browsers`, and `packages` passed.

**Fix:** the `lint` script starts ESLint with an explicit 4,096 MiB heap limit. It passed with the default limit forced down to 1,792 MiB, where it failed before. *Confirmed:* full run [51822002275](https://github.com/Mahipkaushal/yoursearch/actions/runs/51822002275) on `7358963` passed on its second attempt, macOS and the determinism comparison included. In the first attempt GitHub assigned no runner to one macOS job.

### 19.6 Security review of the verifier, and the fixes (2026-12-25 and 26)

The maintainer asked for a read-only security review of `scripts/provenance/` and its tests, and then authorized fixing every finding. The review was done by the tool that wrote the code and by a second, separate instance of it. **It does not replace an audit by someone else.** It found no way to get forged or exchanged evidence accepted, and these problems:

| Finding | What was wrong | Now | Test |
| --- | --- | --- | --- |
| M-1 | A script started through a symbolic link or junction did nothing and exited with 0 | One shared check resolves both paths (`scripts/main-module.ts`), in all ten build and check scripts that had the fault. The demo scripts in `examples/` still have the old check | `release-entry-points.test.ts`, "scripts started through a link": six scripts, each by path and by directory |
| M-2 | The deployment environment in the certificate was ignored, so another job of the same run would have passed | It must be `npm-publish` | `provenance.test.ts`, "the release identity", and a real package signed in an environment of that name |
| M-3 | The release brought its own verifier, and the expected commit was read from GitHub | `verify-staged.ts` runs from a separate clone at a pinned commit, refuses the release commit, and requires the release commit as the maintainer noted it. It prints commit, run, stage ids, digests, and log indexes | `release-entry-points.test.ts`, "refuses ..." |
| M-4 | Many checks could be removed without a test failing | See "Mutation test" below. The tests compare the reason of a rejection, not only its kind, and run the scripts as programs | All four test files |
| L-1 | A certificate date that does not exist passed the validity check | Dates are parsed strictly, and a bad one is a rejection | "must have dates that exist", "reads both kinds of time" |
| L-2 | The repository and owner ids were taken from the evidence | Both are pinned in `release-common.ts` | "rejects evidence of a whole other release" |
| L-3 | The check that the trusted root is current accepted unsigned and expired metadata | `scripts/provenance/tuf.ts` checks signatures, thresholds, versions, and expiry dates, from a pinned metadata root | `tuf.test.ts`, with test keys and with Sigstore's recorded files |
| L-4 | The result was not tied to what is approved | Approval by the printed stage ids. *Updated (section 19.10):* only with a separate authorization, within one session after a repeated check (`RELEASING.md`) | "prints and records what passed" |
| L-5 | npm's configuration decided which registry was checked | The registry is passed to every npm command | "prints and records what passed" compares the exact commands |
| L-6 | Packages that failed verification were still installed and run | Nothing is installed unless all seven pass, and the CLI runs only if npm installed the verified bytes | "installs nothing when one package fails", "does not run the CLI" |

Also fixed: the tag lookup matched other refs whose names end the same way; padded object identifiers were accepted; the owner's URL in the certificate was not compared.

**What the environment field means.** This was checked before it was enforced:

- *Documentation:* Fulcio defines `1.3.6.1.4.1.57264.1.23` as "Deployment Environment", copied from GitHub's `environment` claim, which GitHub describes as "the name of the environment used by the job".
- *Genuine certificates against the workflow files at the exact commits:* `@biomejs/biome` 2.6.12 (`npm-publish`), `vitest` 5.1.2 (`Release`), and `pnpm` 12.30.1 (`release`) carry the name their publishing job declares, letter case included. `rollup` 5.2.1 and `@playwright/test` 1.66.1 publish from jobs without an environment, and their certificates do not have the field. For Biome, GitHub's record shows that only the publishing job was running when the certificate was issued.
- *Limit:* the field names the environment. It does not show that the environment was protected or that anyone approved the job. The preflight and the environment's own rules cover that.
- The token subject (`.24`) is not checked. Its format can be configured, and GitHub documents a new one with ids for repositories created after 2026-07-15, which includes this one. No genuine example of that format was examined.

**Corrections to what was reported before:**

- "33 of 34 checks caught" (section 19.4) covered checks that the author had picked. It said nothing about the others.
- The comment on the recorded packages said that their expected values were not read from the evidence. They were. They have now been compared with independent sources: the registry's tarballs, GitHub's records of the repositories and runs, and the workflow files. Only the run ids come from the evidence.
- The test certificate authority used the verifier's own code to build what the certificate log signs, so an error in it would not have shown. It now builds that itself. It still shares the DER encoder and the provenance statement with the verifier; for those, only the recorded packages are independent evidence.

**Mutation test.** A script, not the author, chose the changes this time. In the verifier and the two release checks it disabled every `if`, every single part of a combined condition, every call of a checking function, and every failing exit code: 319 changes, one at a time.

- The first run caught 220. The 99 others showed real gaps in the tests, among them a certificate whose list of log timestamps is empty, and in `verify-published.ts` a failed release run and digests of another version. The code handled all of these correctly, but nothing would have noticed if it had stopped doing so. They have tests now.
- After that, 62 changes stay unnoticed. Three of them (a changed, missing, or extra tarball) are caught by `check-packages.test.ts`, which was not part of the run. The others were read one by one: 42 are in `scripts/provenance/`, 17 in the scripts. As far as that reading goes, none lets wrong evidence pass: another check rejects the same input, or the script stops with a less clear error. For malformed certificates it was confirmed that OpenSSL refuses them first.
- This kind of test finds checks that nobody would miss. It cannot find a check that was never written.

**Checks.** Locally on Windows, all of these passed: format, lint, types, dependency boundaries, licenses, audit, all Vitest tests, bundle sizes, the publishing build, and `check-packages` with its installs. The check of the trusted root also passed against Sigstore's live repository, and it failed as it should with a clock set after the metadata's expiry.

**Full CI.** The maintainer started the full tier on `892d3b2`, the commit with all fixes: run [51843615225](https://github.com/Mahipkaushal/yoursearch/actions/runs/51843615225). It passed on the first attempt, with no failed or skipped jobs:

- the tests on Linux, Windows, and macOS, each with Node.js 22 and 24;
- the browser tests, the package-content checks, and the cross-platform determinism comparison (Linux and Node.js 24 for the first two).

This run tests the verifier with synthetic evidence and recorded public packages only. **The release workflows (`release.yml`, `release-verify.yml`) have not been run on GitHub.** Tests only check their files and scripts.

**What remains:**

- **U-14 stays open.** No package of this project has passed real provenance verification, and none has been staged or published. The evidence for this project's own identity, with its ids, tag, and environment, is synthetic.
- **U-15 stays open.** The verifier is not accepted until the maintainer approves it explicitly. Neither this review nor the CI result is that approval.
- The verifier clone protects the check only if the maintainer really takes both commit ids from a note outside GitHub. The script cannot prove its own integrity.
- The first pin is the commit accepted with U-15. Nothing independent of the maintainer's review vouches for it.
- **The verification after the approval was not independent.** At `892d3b2` it ran from `main`, which contains the release that it verifies. *Implemented since, section 19.7.*
- **The environment claim in the certificate proves no approval.** It identifies the environment that the job named, not that GitHub enforced protection rules or that a person approved.
- Metadata of Sigstore's repository can be withheld until its signed timestamp expires, about a week. No state is kept between runs, so an older file that is still valid is not noticed. *Recorded as a P2 risk in section 19.8.*
- Only the current version of Sigstore's log and P-256 keys are supported. If npm moves to another log, every verification fails until the verifier is extended.
- Provenance shows which job of which commit staged the bytes. It does not show that the build before it was clean.
- The answers of the live `npm stage` commands, approval by stage id included, are known from npm's source and documentation only. That a stage id always means the same bytes is an assumption.

### 19.7 Independent verification after the approval (2026-12-26)

The maintainer made this a condition for every release and authorized its implementation. Before, the check after the approval was a workflow on `main`, with verifier code that the release itself could have changed.

**How it works now**

1. `verify-staged.ts` checks the seven stagings from the pinned verifier clone, as before. Only if all pass, it writes an **approval record** to a new file outside the clone: version, release commit, run, attempt, verifier commit, and for each package the stage id, the SHA-512 of the staged tarball, and the transparency-log index of its attestation. *Updated (section 19.10):* also the time of the check and the signing time of each attestation. The script names the file itself, in the folder `--save-to`, and never replaces one.
2. The maintainer approves those stage ids. *Updated (section 19.10):* only after an authorization of their own.
3. `verify-published.ts` runs from the same clone: `--verifier`, `--commit` (both from the maintainer's note), and `--approval`. It needs only Node.js, git, and npm, installs nothing, and runs nothing of the release.
4. Only then come the installation check (`release-verify.yml`) and the GitHub Release.

**What `verify-published.ts` requires**

| Subject | Requirement |
| --- | --- |
| Verifier | An own git checkout at the pinned commit, without local changes, and not the release commit (`scripts/pinned-verifier.ts`, the same code for both checks) |
| Release | The tag is on the noted commit, here and on GitHub, and the commit is on `main`. The run is the successful `release.yml` run on that tag |
| Approval record | Complete, for this commit, by this verifier (or by one that the maintainer names with `--approved-by`), and never by the release commit |
| Trusted root | Current, by Sigstore's signed metadata |
| Each package: bytes | The downloaded tarball and the registry's `dist.integrity` both have the recorded digest |
| Each package: provenance | Exactly one attestation, which passes the complete verification of section 6.7 for the recorded run **and attempt**, and is **the recorded log entry** |
| Each package: manifest | The manifest in the tarball is right for this package and version. The registry serves the same name, version, dependencies, peers, bin, engines, and scripts, and no install script |
| Each package: registry | The version is `latest`, no newer release version exists, and nothing of the package is left in staging |

Anything that cannot be established counts as a failure, and one failure fails the release. `verify-staged.ts` now checks the manifest too, so that a manifest that this verifier refuses is found before the approval and not after it.

**Tests**

- `release-entry-points.test.ts` runs both verifiers as programs, in a clone without dependencies. Both refuse a wrong or short pin, the release commit as verifier, local changes, a copy inside another checkout, a moved tag, a commit that is not on `main`, a failed or unknown run, and a trusted root that is not current or cannot be checked. `verify-published.ts` also fails for a missing, substituted, modified, or badly signed package, another digest, log entry, or attempt, a staging that is left, an npm that does not answer, and a record that is missing, damaged, or for something else. A test also hands the record that `verify-staged.ts` wrote to `verify-published.ts`.
- `release-verification.test.ts` covers the parts: each field of the record, each field of the registry's manifest, newer versions, and genuine provenance of another staging.
- `workflows.test.ts` forbids workflows to run either verifier. *Updated (sections 19.10 and 19.12):* also `verify-partial.ts` and `check-assessment.ts`, and package scripts that start one of the three. It finds them by name only, so it is a regression guard and no security boundary (section 19.10).
- **On the live registry,** with a genuine package of another project (`@biomejs/biome` 2.6.12): the bytes, the manifest comparison, and the provenance passed. Another digest, log entry, or commit was rejected, and so was a package that does not exist. For eight packages of other projects, the registry's manifest fields equalled those in the tarball.
- **Mutation test,** as in section 19.6, for the five changed files: 110 changes. The first run caught 85. Most of the others were rules for the packed manifest that had no test, which they have now. 15 stay unnoticed. Read one by one, they are variants of the tar format, and guards after which the next line fails anyway (a missing option, for example).

**Full CI on `ed5bead`: failed** (run [51914771318](https://github.com/Mahipkaushal/yoursearch/actions/runs/51914771318), attempt 1). Both macOS jobs failed in the tests, so the determinism job was skipped. The Linux, Windows, browser, and package jobs passed. The cause was a defect in `verify-staged.ts`, not only in a test: it compared the path of the approval record with the clone's path as text. It therefore missed a record inside the clone when the clone was named through a link, as macOS does for its whole temporary folder. The record was then written into the clone, and every later check refused that clone because of the extra file. No package could pass wrongly because of this. The script now compares the real folders, and the test names the clone through a link on every platform. The old code fails that test on Windows too. The fix is `e442450`.

**Full CI on `78bc6b5`: passed.** The maintainer started the full tier on this commit, which contains the fix: run [51918431404](https://github.com/Mahipkaushal/yoursearch/actions/runs/51918431404). It passed on the first attempt, with no failed or skipped jobs:

| Jobs | Result |
| --- | --- |
| Tests on Linux, Windows, and macOS, each with Node 22 and Node 24 | passed |
| Browser tests | passed |
| Package checks | passed |
| Cross-platform determinism | passed |

This run says nothing about how npm really stages, approves, or publishes. The tests use synthetic evidence, recorded public packages of other projects, and stand-ins for npm and GitHub.

**What this does not show**

- **U-14 stays open.** No package of this project has been staged, published, or verified.
- **U-15 stays open.** The maintainer has not accepted the verifier. The CI result is not that acceptance, and the pin does not exist until then. *Updated (section 19.8):* a candidate pin may exist before, for the first staging only.
- **The pinned verifier still needs an independent review.** Its commit cannot be accepted as the pin for release verification before that. *A further review has taken place since; what it does and does not settle is in section 19.8.*
- **The release workflows have not been exercised in a real release process on GitHub.** Tests only check their files and scripts.
- **How npm behaves after an approval is not verified** against an actual release of this project, neither the staging list nor the provenance. The check assumes that an approved staging disappears from `npm stage list`, and that npm publishes the attestation of the staging unchanged. If either is wrong, the check fails for a good release. That is the safe direction, but the script would then need a reviewed change after the packages are live. npm's source shows that a listed staging has a `status`; its values are not documented. *Added 2026-12-26:* npm's documentation says "Successfully published or rejected versions no longer appear in the list" [N3], but it says so about batch actions in the "Staged Packages" tab on npmjs.com. For `npm stage list` this is a hint, not proof. *Added 2026-12-31:* one value was seen, `validating`, for the placeholders right after they were staged (2026-12-29).
- The public registry does not show stage ids. The link from a stage id to a published package is the approval record: the stage id's bytes and log entry were checked before the approval, and must be found again after it. The two checks trust npm that the id they saw is the one that was approved.
- The approval record is an ordinary file of the maintainer. Changing it cannot make a package pass that the release run did not sign, because the provenance is verified again. Whoever controls the maintainer's computer can defeat both checks.
- The check looks at one moment. It does not watch the registry afterwards.
- Installation is still tested by code from `main`. It proves nothing about the origin of the packages.

### 19.8 Further review of the verifier, and the release procedure (2026-12-26)

Documentation only: no script, test, workflow, dependency, or setting was changed, and nothing was staged, approved, or published.

**The review.** Another Claude Code subagent reviewed the release verification. As the maintainer reported it, the review found no immediate critical bypass, and it considers the architecture acceptable for an initial release if the remaining risks are documented and managed. Its report is not in this repository, and the commit that it reviewed is not recorded here. Like the review of section 19.6, it does not replace an audit by someone else, and it closes no gate.

**P2 risk for the initial release: no persistent TUF rollback protection.** `scripts/provenance/tuf.ts` asks Sigstore's TUF repository which trusted root is current. Three properties have to be kept apart:

| Property | State |
| --- | --- |
| Signatures and content of the metadata | **Checked in every run.** Each file needs signatures by a threshold of the keys of its role, starting from the pinned `tuf-root.json`. New metadata roots are followed one version at a time. The snapshot and targets files must have the version, and the digest if one is given, that the signed file before them names |
| Freshness | **Checked in every run, by expiry date only.** Expired metadata is rejected. Metadata that has not expired yet can still be older than the newest |
| Rollback protection between runs | **Missing.** The verifier stores no versions that it has seen. Each run starts again from the pinned files, so it cannot notice that it is served older metadata than in an earlier run |

- **What can happen:** somebody who controls the download, or the network path to it, replays older metadata that is correctly signed and has not expired, after Sigstore has published or rotated to newer metadata. The verifier then regards the pinned `trusted-root.json` as current although Sigstore has replaced it, so a key that Sigstore has withdrawn could still be trusted.
- **What limits it:** a replay cannot add trust, because only the pinned file is ever used. Accepting forged provenance would also need a compromised Sigstore key or service. Without any of the repository's signing keys, a replay works only until the signed timestamp expires, about a week. That limit does not hold against somebody who also has a replaced timestamp key and hides the newer metadata root. *Corrected 2026-12-26, from the code and the real metadata:*
  - In the pinned root, one key signs both the timestamp and the snapshot, and one signature is enough for each. Its holder can sign new ones with any expiry date.
  - The targets file needs three of five other keys. The holder of the timestamp key cannot forge it, but the existing one (version 14) is valid until 2036-05-09. The current snapshot (version 166) is valid until 2036-10-04, so neither date is a useful limit.
  - What ends the replay is the expiry of the metadata root: **2027-04-22** for the pinned version 16, or the date of a later root that is served and still lists the replaced key. The verifier rejects every run after that.
- **Decision needed:** this is documented as a P2 risk of the initial release, **subject to the maintainer's explicit acceptance**, which is pending. The alternative is to implement persistent protection before the first approval, with a new verifier candidate and review. One of the two is a condition of U-15 below. *Updated 2026-12-31:* **the maintainer accepted the risk for the first release.**
- **Later, if the risk is accepted:** persistent rollback protection is planned for a release-hardening milestone after the initial release. It should keep the trusted metadata versions, or equivalent authenticated state, between runs, and reject anything older. Even then, metadata that no run has seen yet can be withheld until the older one expires.
- Until then, no document may describe the verifier as having complete TUF rollback protection.

**All seven packages are one release.** Both checks expect the complete set, and neither can treat a part of it as a verified release. The procedure in `RELEASING.md` is therefore:

1. Build and validate all seven packages (`release.yml`, job `verify`).
2. Run `verify-staged.ts` for the complete set.
3. Inspect its output and the approval record: name, version, stage id, digest, and provenance evidence of each of the seven.
4. Only after all seven have passed, and only with the maintainer's authorization for this version, release commit, and all seven stage ids, approve each package. These are seven separate operations.
5. Run `verify-published.ts` from the pinned verifier clone for all seven. A pass verifies the publication on npm. The release is complete only after the remaining steps in `RELEASING.md`, "After the approval".

Approving `core` first and the rest later is not the procedure. The dependency order of section 6.9 stays, but only as the order of the approvals within one session. **No single package may be approved before all seven have passed.** That is a rule of this procedure; npm does not enforce it. npm approves each version separately and offers no atomic approval of several packages: its batch action is documented as a set of independent actions (section 5, item 21). So a partial result remains possible. **A subset that is approved or live is neither a completed nor a verified YourSearch release;** section 6.11 says how to recover.

**The first staging is a verification-only exercise.** It confirms the decision of section 6.7 and gives it a fixed end. `RELEASING.md` ("First staging: verification only") has the steps:

1. Complete the local preflight checks and prepare the release as documented.
2. Stage the complete set, only when the maintainer explicitly authorizes that staging.
3. Run `verify-staged.ts`, and inspect all results and the approval record.
4. **Stop before approving or publishing anything.**
5. Record what npm really did, and report every discrepancy before going on.

Three kinds of statements must stay apart:

- **Observed in the exercise, and recorded:** whether all seven can be staged; whether the stage ids and digests match the verifier's records; whether the provenance evidence is available and stays so; whether stagings appear in npm's list, and rejected ones disappear from it; and whether the verifier rejects input files that do not match the stagings.
- **Shown by automated tests only:** that `verify-staged.ts` rejects missing, unexpected, and tampered packages on npm, and that `verify-published.ts` rejects a wrong publication.
- **Unknown until a separately authorized approval:** whether approving a stage id publishes exactly the staged bytes, as `latest`; whether the registry then serves the provenance (U-1); whether an *approved* staging disappears from the list; and whether `verify-published.ts` passes on a real publication of this project.

So a passed exercise does not validate the approval and publication part of the lifecycle. The third group is the subject of U-16 (section 19.10). One more limit concerns its timing:

- The stop can outlast the 2-day window of a new trusted publisher (U-11). The stop is not skipped for it. npm says that an expired configuration "can no longer be used or edited" [N1], so a new one is needed before anything is staged again. Whether the expiry affects versions that are already staged is not documented. In npm's source, `npm stage approve` uses the maintainer's login and not the trusted publisher, but that does not show how the registry behaves.

**U-14 stays open.** The verifier has been tested against genuine provenance of other projects' packages. That does not show that YourSearch packages have been staged, published, or verified. The gate closes only when real evidence of all seven YourSearch packages has been verified. That means the staged packages, before any approval. The published ones are the subject of U-16 (section 19.10), and the check after the approval stays mandatory for every release in any case.

**U-15 stays open.** The review supports the architecture, but that is not the acceptance. The gate closes with these five decisions of the maintainer and nothing else. TD-31 and `RELEASING.md` (gate A) list the same five in the same order:

| Decision | State on 2026-12-26 |
| --- | --- |
| **1. Verifier commit.** The exact verifier commit to be pinned is confirmed, and an independent review covers it (section 19.10) | Open. There is no candidate since the verifier was changed (section 19.10); the commit that the further review covered is unknown. *Updated 2026-12-30:* for the first release, which review is enough was decided (header of this plan). *Updated 2026-12-31:* a first and a second one asked for changes; the changed commit needs another one. *Updated 2027-01-01:* **confirmed:** `5d5df09`, after the fourth review |
| **2. Trust files and pinning.** The maintainer has explicitly accepted the trust anchor (`trusted-root.json`, `tuf-root.json`) and the pinning procedure | Open. The fingerprints and a candidate procedure are documented. The maintainer's acceptance is pending, and so is the independent comparison of both fingerprints |
| **3. TUF rollback protection.** The limit is documented, and it is explicitly accepted as a risk of the initial release or removed first by implementing persistent protection | Open. Documented here; the maintainer's explicit acceptance is pending. *Updated 2026-12-31:* **accepted** as a risk of the first release |
| **4. The first staging.** npm's staging has been tried in practice in the first staging, and the maintainer regards every difference from the expected as settled. *Changed (section 19.10):* this condition also named the approval lifecycle, which nobody can try before an approval. That part is U-16 now | Open; needs the first staging |
| **5. Remaining limits.** The maintainer explicitly accepts the remaining limits (sections 19.6 and 19.7, and this one). For npm's behavior after an approval, that means knowing that it is unknown. It does not mean accepting that it is right: U-16 has to show that | Open |

**Order:** the first staging needs a pinned verifier, and the acceptance of U-15 needs the results of the first staging. So the maintainer first confirms a commit as the *candidate* pin, which is good for the exercise only. No approval is possible before U-15 is accepted. If the verifier has to change after the exercise, the new commit is reviewed and pinned, and it checks the staged packages again.

### 19.9 Status of the maintainer decisions on the release gates (2026-12-26)

This section records what is documented and which decisions of the maintainer are pending. **It authorizes no merge, tag, staging, approval, publication, or GitHub Release. U-14, U-15, and U-16 are open, and S3 has not been accepted.**

| Subject | Documented | Pending |
| --- | --- | --- |
| Verifier commit | `78bc6b593f8dc8b2e204043ca5752a12b01b1d77` was the provisional candidate. **It no longer is,** because the verifier was changed after it (section 19.10). There is no new candidate yet | A new candidate that meets the requirements of section 19.10, the reviewed commit (below), and the confirmation right before the first staging |
| Trust anchor | The two files and their fingerprints are recorded (section 19.2) | The maintainer's independent comparison of both fingerprints, and the acceptance |
| Pinning procedure | A candidate procedure (`RELEASING.md`, "The verifier clone") | The maintainer's acceptance, and the comparison above |
| Missing TUF rollback protection | A P2 risk of the initial release (section 19.8). If it is accepted, persistent protection is planned as later hardening | The maintainer's decision: explicit acceptance of the risk, or implementing the protection before the first approval. *Updated 2026-12-31:* accepted |
| S3 acceptance | Separate from U-14 and U-15: accepting S3 closes neither gate and authorizes no approval on npm | The acceptance of S3 |
| Merge, tag, staging, approval, publication, and GitHub Release | The procedure only | Every authorization. None has been given |

**Why `78bc6b5` was the candidate.** `e442450` was the last commit that had changed the verifier. `78bc6b5` follows it, changes only documentation, and is the commit on which the full CI tier passed (section 19.7). Its `scripts` folder has the git tree id `d97ff35cf1f9082b492cf1e5311337a97915f990`. In a new clone without dependencies, both checks accepted this commit as their pin and then stopped at the first missing input. They refused another commit and the release commit.

**The reviewed commit is unknown.** Nobody has recorded which commit the further review of section 19.8 examined, so no document may say that it covered `78bc6b5`. It did only if, for the reviewed commit, `git rev-parse <commit>:scripts` gives the tree id above, and `package.json` and `.gitattributes` are the same as in `78bc6b5`. Even then it does not cover the change after it; see section 19.10.

**A candidate can still change.** S4 to S6 and the merge to `main` come before the first staging. A change to `scripts/`, `package.json`, or `.gitattributes`, or a new trusted root at Sigstore, means that a candidate is looked at again (`RELEASING.md`, "The verifier clone").

**Full CI.** The last full run (51918431404) is on `78bc6b5`. No full run exists for anything later. Section 11, item 6, asks for one on the S3 head, and the older run is not recorded as a substitute. Since the change of section 19.10 it does not cover the current scripts either.

### 19.10 The gates before and after the first approval (2026-12-26)

**The problem.** No package may be approved while U-14 or U-15 is open (TD-31; review, section 8.2). But section 19.8 had made npm's approval lifecycle a condition of U-15, "as far as that is possible before publication", and asked for the acceptance of limits that include npm's untested behavior after an approval. Read strictly, U-15 needed an approval, and the approval needed U-15.

**The solution.** What can be known only after an approval is no longer part of U-15. It is a question of its own, U-16. Nothing was dropped or accepted by this: each condition is now in the gate where its evidence can exist. The rule that U-14 and U-15 block every approval stays as it was. U-15 is again what it was when it was opened: the acceptance of how the verifier works.

| Gate | Contains | Evidence comes from | Blocks |
| --- | --- | --- | --- |
| **A: before the approval** | U-14, U-15, and every other prerequisite: S3 to S6 and the merge, private vulnerability reporting (C-2), the one-time setup with M-0, M-2, M-3, M-5, M-10, and, as proposed, M-6 (below), phase B with U-3, the preparation of the release, and an authorized staging | Reviews, the maintainer's decisions and confirmations, scripts, and the first staging | Gate B, and so every approval |
| **B: controlled approval** | The maintainer's explicit authorization, which names the version, the release commit, and all seven stage ids. It is recorded in TD-31, committed and pushed before the first approval | The maintainer only, after gate A has passed | Every approval |
| **C: after the approval** | U-16, which includes U-1 | npm's real answers for the approved packages | The completion of the release |

`RELEASING.md`, "Approval gates", is the complete checklist. For gate A it separates what the maintainer confirms by hand, what scripts check, and what is still to be decided. Private vulnerability reporting is in the first group, because the preflight does not check it. The order for the first release is:

1. The implementation of S3 is accepted, S4 to S6 follow, and `milestone/m5-release` is merged to `main`. Each is a decision of its own, and none of them closes a gate.
2. A verifier commit is confirmed as candidate (below). It is good for the first staging only.
3. The first staging is authorized and done, and ends without an approval. If all seven packages pass and every difference is settled, U-14 can be closed.
4. The maintainer decides on the conditions of U-15. The candidate becomes the accepted pin. If another commit is accepted instead, it has to check the staged packages again, and U-14 rests on that check.
5. **Gate A has passed.** Nothing is authorized by that.
6. **Gate B:** the maintainer assesses open requests of other versions (section 19.12), and decides whether to authorize the approval of these seven stagings. If yes, the authorization is recorded, `verify-staged.ts` runs once more, and the seven approvals follow in one session (below).
7. **Gate C:** `verify-published.ts` for all seven, from the same pinned clone. U-16 closes only if it passes, and only with npm's real answers.
8. The remaining steps in `RELEASING.md`, "After the approval". Only then is the release complete.

**What blocks the first approval, and what cannot:**

| Statement | Before the approval | After it |
| --- | --- | --- |
| The five decisions that close U-15 (section 19.8) | Blocks (U-15) | - |
| The rules of the gates, and the place of M-4, M-6, M-7, and M-9, are decided | Blocks; no part of U-15 | - |
| All seven stagings pass, with the right stage ids, digests, and provenance | Blocks (U-14) | - |
| The published bytes are the staged ones, and the version is `latest` | Unknown; recorded as unknown | Must hold (U-16) |
| npm serves the expected provenance (U-1) | Unknown; recorded as unknown | Must hold (U-16) |
| An approved staging disappears from `npm stage list` | Unknown; recorded as unknown | Must hold (U-16) |
| `verify-published.ts` passes for a real publication of all seven | Shown by automated tests only, which is not enough for any gate | Must hold (U-16) |
| Private vulnerability reporting, the one-time setup with M-0, M-2, M-3, M-5, M-10, and, as proposed, M-6, S3 to S6, and the merge | Blocks | - |
| Release immutability (M-8) | Does not block | Must be enabled before the GitHub Release |
| M-4, M-7, and M-9 | Not decided. Proposal: recommended, and they block nothing (below) | - |
| Which dist-tag the placeholders keep after phase B (U-3) | Recorded in phase B. The record is needed, but the answer blocks nothing | Can no longer be seen reliably |
| How the 2 days of a new trusted publisher are counted (U-11) | Unknown | Recorded, as observed or as still unknown. It does not block the release |

**If gate C fails,** the packages are live and cannot be taken back. Section 6.11 applies, and U-16 stays open. Nothing is released again by itself. A corrective release is a new release: its staging needs an authorization of its own, and then it passes gates A and B with its own stage ids. It does not wait for U-16; otherwise the same circle would come back. One case is foreseeable: if npm keeps approved stagings in its list, the script fails for a good release. The check is not skipped then. The script needs a reviewed change, and the changed one runs as a new pin with `--approved-by` (`RELEASING.md`, "Recovery").

**One approval session.** A pass must not turn into a permission that never ends, so an authorization is good for one session, which starts with a repeated check. `RELEASING.md`, "One approval session", has the exact rules:

- **Two records.** The authorization names the *authorized record*. The repeated check writes the *session record*. Both are kept, and the second never takes the place of the first.
- **What must be equal:** `version`, `commit`, `verifier`, `runId`, `runAttempt`, and for each package `name`, `stageId`, `integrity`, `logIndex`, and `signedAt`. The signing time belongs to the log entry, so the same entry always gives the same time. **What changes:** only `verifiedAt`, and with it the file name. So a text comparison of the two files must show exactly one changed line, and a test shows that it does. The maintainer makes this comparison; no script does.
- **Two limits,** in UTC: at most 24 hours from the time written in the authorization to the `verifiedAt` of the session record, and at most 30 minutes from that `verifiedAt` to npm's confirmation of each approval. Both numbers are proposals of this section. They are controls of the maintainer's process, not limits of npm, and nothing enforces them.
- **Ten steps in a fixed order:** check the authorization, both commits, and the stage ids; verify the two records; compare them; create the evidence file; `SENT` before each approval command; the actual answer right after it; `NOTE` for anything unusual; `END`; the SHA-256 value of the closed file; and that value in TD-31.
- **Session evidence.** The maintainer keeps one text file for each session, as an operational append-only record. The procedure keeps it so; a text file is not technically immutable. It is never overwritten or begun again, also after an interruption. It contains both records with their SHA-256 values, the start, the compared fields and the result, and for each package the stage id, when the request was sent, and what npm answered. Its own SHA-256 value goes into TD-31. npm's client shows no time with its answer, so the times are recorded by the maintainer. They are operational evidence, not npm's.

**An interrupted approval, and the check for it.** If some packages are approved and others are not, `verify-staged.ts` can never pass again, and `verify-published.ts` cannot pass yet. The runbook used to say "Approve the rest: they passed the same check". Then, for a short time, it asked the maintainer to run both, read two failures, and compare every package by hand. That was replaced too: a procedure that teaches to read a failure as acceptable is a bad safeguard.

`verify-partial.ts` now checks all seven in one run. It was assessed first whether that is possible without weaker checks and without guesses about npm:

| Question | Answer |
| --- | --- |
| Are existing checks weakened? | No. A published package passes the same function as in `verify-published.ts`, and a staged one the same function as in `verify-staged.ts`. Both scripts still require all seven in their own state |
| Is anything assumed about npm that nobody has observed? | No more than in the other two. The state is what npm shows: published means that the version is on the registry and no staging is listed; staged means that the registry answers without the version and the recorded staging is listed. Both, neither, no answer, or another form of answer fails |
| What if npm behaves in another way? | Then the check fails for a good package, and the process stops. That is possible, for example if npm keeps approved stagings in its list, or removes a package from the registry whose placeholder was rejected (U-3) |
| What remains unknown? | How npm answers during an approval. The `status` of a staging has no documented values, so it is recorded and not interpreted; only a difference between the stagings that are left stops the check. A package that was just approved could look staged for a moment. That is why the maintainer compares the result with the session evidence, and why it is one moment only. The next paragraph is about the hardest case |

It writes a record of all seven in every case, also after a failure, never replaces one, and never authorizes anything. It refuses to pass when all seven are in the same state, so it cannot replace either of the other checks, and its record is refused as an approval record. If it does not pass, there is no way to a further approval: the process stops, the maintainer decides about the live packages, and the version is given up. If it passes, the rest may be approved only with a new explicit authorization and a repeated check. **Whether to allow that at all is a pending decision of the maintainer. Until it is accepted, a partial approval means giving up the version.** The tests use stand-ins for npm; the script has never seen a real partial approval. It also stops when npm does not give all stagings that are left the same `status`. That interprets no value: a difference is only a reason to stop, and equal values prove nothing.

**A request without a clear answer.** An approval can be sent and get no answer: a timeout, for example. npm may then still list the staging, although the approval takes effect later. No script can see that, because only the maintainer knows that a request was sent, and npm documents no state for it. So the runbook makes it a state of its own, `UNKNOWN` ("Requests without a clear answer"):

- It is never counted as staged, rejected, or published, whatever a list or a status shows. The request is never sent again, and no other package of that release is approved while it is open.
- Only two things resolve it: the verified publication of exactly this package and version, with the check of the bytes and the provenance, or npm's explicit confirmation of a final state of this stage id, such as a confirmed rejection or cancellation. A continued listing, an ordinary status, or a version that is missing on the registry is not enough.
- If neither comes, it stays `UNKNOWN`. It is escalated and monitored. Giving up the version is possible, but does not rule out that the package goes live later. An earlier text of this section said only that the version is given up then, which sounded as if that settled the request.
- npm 11.21.3 does not repeat an approval request by itself after an error. Section 19.11 has the evidence, and what it does not cover. It prints its message about a rejection after any successful answer, without reading the content, so the runbook does not accept that message as proof of a final state.

`verify-partial.ts` says this in every run, and `verify-staged.ts` too, because it can pass as well when the very first request got no answer. `verify-published.ts` says it after a failure. **This stop is a rule for the maintainer that nothing enforces.** *Updated 2026-12-27:* if npm never settles a request, the quarantine of that release goes on; only a separate emergency override of the maintainer could allow another approval in it (section 19.11).

**What the workflow test can show.** `workflows.test.ts` finds the three verifiers and `check-assessment.ts` by their script names, in the steps of all workflows and in the package scripts of the workspace. That guards against adding such a step by mistake. It is no security boundary: a verifier that was renamed or copied, a name put together at run time, or another script that imports a verifier is not found. The install check already runs verifier code in a workflow this way, on purpose, because `check-published-install.ts` imports a function of `verify-published.ts`. So the test does not prove that no workflow can execute verifier logic. The protection is that a release is verified from the pinned clone only, and that no result of a workflow replaces that.

**Settings that may or may not block an approval.** An earlier version of the runbook listed the whole one-time setup in gate A. That made M-4, M-7, and M-9 blockers, although section 9 gives them no blocking effect, and S3-D19 calls only private vulnerability reporting a blocker. It approved doing all of them before the first release. The assessment:

- **M-4, Actions settings: recommended.** The workflows already pin every action to a commit and limit their own permissions, which `workflows.test.ts` checks. The settings are a second barrier. Part (a) may have to be turned off again if GitHub refuses the local reusable workflow (U-12), so it cannot be an unconditional condition.
- **M-7, ruleset for `main`: recommended.** It protects against mistakes and is useful. But the release is one commit that the maintainer reviewed and noted, full CI has to pass on exactly that commit, and the verifier compares the tag with the note.
- **M-9, dependency graph: recommended.** It serves Dependabot. The release run has its own audit.
- **M-6, tag ruleset: part of gate A.** Section 9 gives it no blocking effect either. But section 6.10 (item 3) relies on it: the environment accepts every `v*` tag, and this ruleset limits who can create one. No script checks it.

"Recommended" means: done before the first release as S3-D19 says, with the state recorded in TD-31, but an open one does not block an approval by itself. **This is a proposal. The maintainer's decision on all four is pending,** and the decision itself is an item of gate A.

**The messages and the approval record.** After a pass, `verify-staged.ts` printed "Approve exactly these stage ids, right away". That contradicted both the stop of the first staging and gate B. What changed in the scripts:

- `verify-staged.ts` says that all seven packages passed, that this does not authorize anyone to approve or publish them, and that "Approval gates" in the runbook says what is needed for that. A test compares the complete closing text.
- It prints the time at which the check started, and records it as `verifiedAt` (UTC, ISO 8601), together with the signing time of each attestation. **This is operational evidence by the clock of that computer. It is not authenticated and proves no freshness.**
- It takes a folder (`--save-to`) instead of a file name (`--approval`), and writes `approval-<version>-<time>.json` there. An existing file is never replaced; that is an error. So the record that an authorization rests on stays, and no step asks to delete one.
- `verify-published.ts` requires both times in the record, in exactly that form, and prints when and by which verifier commit the stagings were verified. It does not judge their age. It speaks of "recorded" stagings, because it cannot know who approved them, and says after a pass that the release is not complete yet.

`verify-partial.ts` is new. For it, the check of one staged package became a function of its own in `verify-staged.ts`, and what both later checks do first (pinned checkout, record, tag, run, trusted root) moved to `pinned-verifier.ts`, together with the code that writes records. It takes the time `checkedAt` before its first check. That is the time by the clock of that computer, and it proves nothing about freshness.

What is verified about a package did not change: the bytes, the stagings on npm, the provenance, the manifests, the trusted root, the release run, the tag, and the pinned checkout are checked as before.

**The candidate is open again.** The changes are in the verifier's own source, so `78bc6b5` is not used any longer, and its review question cannot be carried over unchecked. Until they are committed, there is no commit that could be named. A commit can be confirmed as the new candidate when:

1. it contains the changes, and `git diff 78bc6b5 <commit> -- scripts package.json .gitattributes` was read in full. Today that shows nine files: `verify-staged.ts`, `verify-published.ts`, `pinned-verifier.ts`, and the new `verify-partial.ts` and `check-assessment.ts` in `scripts/`, and `release-entry-points.test.ts`, `release-verification.test.ts`, `workflows.test.ts`, and the new `check-assessment.test.ts` in `scripts/test/`;
2. an independent review covers it (below; *changed 2026-12-30* for the first release, see the header of this plan);
3. the full CI tier passed on exactly that commit;
4. in a new clone without dependencies, all three checks and `check-assessment.ts` accept it as their pin and refuse another commit and the release commit;
5. its trust files are still the ones of section 19.2, and still Sigstore's current ones;
6. the maintainer confirms it.

**What the reviews cover.** Three things have to be kept apart:

| | Commit | State |
| --- | --- | --- |
| Reviewed independently | **Unknown** (section 19.9) | So no coverage is established for any commit, neither `78bc6b5` nor a later one |
| Former candidate | `78bc6b5` | Replaced |
| New candidate | None yet | Needs the six points above |

Compared with `78bc6b5`, these files are byte for byte the same: everything in `scripts/provenance/` (git tree id `bc5d678fc0d47ef65a3449ba500696820dcefd68`), with the cryptography, the TUF check, and both trust files; `scripts/release-common.ts`; `scripts/package-manifest.ts`; and `scripts/main-module.ts`. **Not the same any more:** `scripts/verify-staged.ts`, `scripts/verify-published.ts`, and `scripts/pinned-verifier.ts`, which decide what is compared and what is recorded. **New:** `scripts/verify-partial.ts` and `scripts/check-assessment.ts`. So *if* the reviewed commit turns out to have the scripts of `78bc6b5`, the review still applies to the first group, and the differences in the other three files and the two new files need a review of their own. If it stays unknown or was another one, the new candidate needs a complete review.

**Still pending, all of it with the maintainer:** the acceptance of this gate sequence and of the session rule with its 24 hours and 30 minutes, whether a partial approval may go on at all, the rules for a request without a clear answer as part of the rules of the gates (strict quarantine of the affected release is the default since 2026-12-27, section 19.11), the proposal to block other versions too, the place of M-4, M-6, M-7, and M-9, the comparison of the trust files, the pinning procedure, the TUF risk, the other limits, the new candidate and its review, U-14, U-15, U-16, and the acceptance of S3.

### 19.11 Strict quarantine, and what npm repeats (2026-12-27)

**The policy.** On the maintainer's instruction, strict quarantine of the affected release is the default for an approval request that is `UNKNOWN`. `RELEASING.md`, "Requests without a clear answer", has the procedure:

1. An unresolved `UNKNOWN` approval request blocks every further approval in that release.
2. The approval request is never sent again.
3. Giving up the version is not assumed to resolve the request.
4. The affected stage id is monitored for as long as the request is open.
5. All operational evidence is preserved.
6. npm's support is contacted when the state cannot be established conclusively.
7. A success message of `npm stage reject` is no proof that the staging was finally rejected.
8. Only a verified publication, or authoritative evidence of a final state of exactly this stage id, resolves `UNKNOWN`.

**What it covers.** Three scopes have to be kept apart:

| Scope | State |
| --- | --- |
| The affected release, which contains the open request | Strict quarantine: no further approval in it while the request is `UNKNOWN` |
| Other versions, a corrective release included | **Decision pending.** The proposal to block their approvals too is no accepted rule. They are not cleared either. The open request may still take effect, so gate B of another version needs an assessment of it (section 19.12) |
| Emergency override | A separate decision about the affected release, below. It clears no other version |

**What the scripts can say about it.** They check one version. They cannot see whether a request of that version is open, and they do not know about other versions at all. So they cannot tell an affected release from another one, and say so: their message stops further approvals in the release they check if a request of it is open, and says that one in another version has to be assessed. An earlier message said "approve nothing" without a scope, which read like a block of every version.

**The emergency override** is a separate decision of the maintainer for one case in the affected release, and no script has or gets an option for it. It needs an explicit authorization, the exact package and stage id, the reason for going on, an assessment of a delayed publication, an assessment of conflicts between versions and dist-tags, and the recorded acceptance of the residual risk. It resolves nothing. It is no recovery mechanism: npm guarantees none, so this plan claims none. No override has been given.

**Does npm repeat an approval request?** The complete evidence, with sources, scripts, and limits, is in [M5_S3_NPM_STAGE_EVIDENCE.md](./M5_S3_NPM_STAGE_EVIDENCE.md). Five things have to be kept apart:

| Kind of repetition | Finding for `npm stage approve` | Basis |
| --- | --- | --- |
| Automatic retry by npm 11.21.3 after an error | **None.** One request after HTTP 408, 429, 500, or 503, after a lost connection, and after a timeout of the client. `fetch-retries` (2 by default) has no effect on it | Source and experiment, below |
| Another request by npm 11.21.3 that is no retry after an error | **Possible, in two cases.** (a) After the registry has asked for the second factor, the client sends the request once more, with it. (b) The client follows a redirect: with 307 or 308 it sends the `POST` again, to the new address | Source and experiment (307 with the npm command, 308 with npm's HTTP library). Whether npm's registry ever redirects this request is unknown |
| Retry by a wrapper or a shell script | Not prevented by anything. Each start of the command is a new request. No script or workflow of this repository runs `npm stage approve`; the runbook forbids doing it in a loop | Search in the repository |
| Manual retry by the maintainer | Not prevented by anything except the rule in the runbook. What the registry does with a second request for the same stage id is unknown | Rule only |
| A delayed operation in the registry | **Cannot be excluded.** The client only sees that no answer came. Whether the registry, or a proxy in front of it, still completes, queues, or repeats the request is not visible in the client's source, and npm documents nothing about it | Unverified limitation |

*The source.* The published package `npm-11.21.3.tgz` was downloaded on 2026-12-27. Its SHA-512 value equals the registry's (`sha512-5Cf+jE+XctbhH/zjOOqXC+ity7eec/Tkk4Ql38tf6w+1htp2wYPHmE4c1R1Es3DY227Ac14+SLrlYJwkBicbTg==`, `gitHead` `29d36eeb0dea9b9ad59a246115045effd4872ca0`). In it:

- `lib/commands/stage/approve.js` sends `POST /-/stage/<stage id>/approve`. It prints its success message when the answer is successful and valid JSON, and does not look at the content.
- `lib/utils/auth.js`, `otplease`: sends the request a second time only after npm asked for the second factor, and only in a terminal.
- `make-fetch-happen` 15.0.6, `lib/remote.js`: lines 84 to 89 exclude `POST` from the retry after a bad status, and line 113 from the retry after an error. `lib/fetch.js`, `getRedirect`: 301, 302, and 303 turn a `POST` into a `GET`; 307 and 308 keep it.
- `lib/commands/stage/reject.js` sends a `DELETE`, which those lines do **not** exclude.

*The experiment.* The same package ran against a stand-in for the registry on `127.0.0.1`, with a made-up stage id, empty configuration files, and no credentials. Nothing was sent to npm. It counted the requests of one command:

| Answer of the stand-in | `approve` | `reject` |
| --- | --- | --- |
| 408, 429, 500, or 503 | 1 `POST`, error | 3 `DELETE`, error |
| Connection closed, or no answer until the client's timeout | 1 `POST`, error | 3 `DELETE`, error |
| 200 or 202 with any JSON, also one that says "failed" or "pending" | 1 `POST`, **success message** | 1 `DELETE`, **success message** |
| 200 with something else than JSON | 1 `POST`, error | 1 `DELETE`, **success message** |
| 307, then 200 | 2 `POST`, success message | 2 `DELETE`, success message |
| 302, then 200 | 1 `POST` and 1 `GET`, success message | 2 `DELETE`, success message |
| Second factor asked, then 200 | 2 `POST`, the second with it, success message | 2 `DELETE`, the second with it, success message |
| Second factor asked, then 500 | 2 `POST`, the second with it, error | 4 `DELETE`, the last three with it, error |

**What follows from it.** Rule 7 is right, and for a stronger reason than before: a rejection is repeated by the client, so even its error does not show that nothing was rejected. The message of `npm stage approve` proves just as little about a publication, which is why `verify-published.ts` is mandatory. And an approval that ended with an error, although the answer was a success that the client could not read, is `UNKNOWN` and not `FAILED`.

**What it does not show.** It shows the behavior of this client version only. It says nothing about how npm's registry behaves. Another version of npm needs a new look.

### 19.12 Gate B: open requests of other versions (2026-12-27)

**The requirement,** on the maintainer's instruction: before gate B, the maintainer identifies and assesses all known open approval requests of other versions that could reasonably affect the release. `RELEASING.md`, "Open requests of other versions", has the fields and the procedure.

| Outcome | When | Gate B |
| --- | --- | --- |
| A | No known request could affect the release | May go on, subject to all other conditions |
| B | Each one that could is resolved, and has no identified impact | May go on, subject to all other conditions |
| C | A potential impact, insufficient evidence, or a request that could affect the release and is still `UNKNOWN` | Blocked. No exception exists or is authorized |

**Manual or automated.** Gate B had no record that a script could read: the authorization is a text in TD-31, and no script looks at it. That stays so. New is only the assessment as a JSON file and `scripts/check-assessment.ts`, which reads it in the pinned clone. It requires every field and refuses unknown ones, repeated ones, unknown words, texts of the template, and a request of the release itself, so nothing incomplete can pass as clean. The outcome follows from the fields; the maintainer does not write it. **But nobody has to run it, no other script reads its result, and it cannot know what the file leaves out or gets wrong.** So gate B is still enforced by the maintainer only.

**Why a script of its own.** `verify-staged.ts` also runs in the first staging, where there is no gate B, and its record is compared field by field. Both would have had to change. The three verifiers check and print the same as before. In `pinned-verifier.ts`, two definitions are now exported and a comment is longer.

**What it means in practice.** All releases consist of the same seven packages, and nobody has observed what npm does with `latest` when an older version is published late. So for an open request of one of them, it will be hard to show that it could not affect a newer version, and outcome C is the likely one. That is a finding for one release, from its own evidence. The broader quarantine is a rule for all versions, whatever the evidence says. It remains a separate decision, and is still pending.

**What does not change:** the quarantine of the affected release, the emergency override, gates A and C, U-14, U-15 with its five decisions, U-16, and the place of M-4, M-6, M-7, M-8, and M-9. The acceptance of the rules of the gates as a whole is still pending, and this requirement is now one of them.
