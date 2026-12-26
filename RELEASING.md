# Releasing YourSearch

This is the maintainer's runbook. The reasons behind each step are in [TECHNICAL_DECISIONS TD-31](docs/TECHNICAL_DECISIONS.md) and the [release plan](docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md).

How a release works: seven packages share one version and one tag. GitHub Actions builds, checks, and packs them once, then **stages** exactly those tarballs on npm through trusted publishing, with provenance and without any npm token. A staged version is not public. The maintainer verifies the staged packages locally, with a verifier that does not come from the release, and approves them with two-factor authentication. The same pinned verifier then checks what npm really published. Only after that is the release complete.

Rules that never bend:

- **Approve nothing unless `scripts/verify-staged.ts` passed for all seven packages.** A green stage run, or an attestation you can see on npm or in the log, is not enough.
- **No release is complete until `scripts/verify-published.ts` passed for all seven packages after the approval.** Until then: no GitHub Release, no announcement, and no "released" in any document. Nothing replaces it: not npm's page, not `npm audit signatures`, and not the **Published install check** workflow, which runs the release's own code.
- **Run both scripts only from the [verifier clone](#the-verifier-clone), never from the release's own files or from `main`.** Otherwise a tampered release could bring a verifier that approves it.
- **Approve only the stage ids it printed, right after it passed.** The result says nothing about any other staging.
- **The seven packages are one release.** Approving or publishing only some of them, `@yoursearch/core` first for example, is neither a completed nor a verified YourSearch release.
- **The first staging is for verification only.** It ends before any approval; see [First staging](#first-staging-verification-only).
- Never run `changeset publish`, `changeset git-tag`, `npm publish`, or `pnpm publish`. Direct publishing is not pre-authorized, not even as a fallback.
- Every publication needs the maintainer's explicit authorization, and so do the npm organization, the bootstrap (phase A), and the trusted publishers.
- Stay logged in to npm only while a step needs it. Then run `npm logout`, and check that `~/.npmrc` holds no token. A logged-in session can publish.

## Open gates

These block the first approval. Close each one in TD-31, not here.

| Gate | What is missing                                                                                                                                                                                                                                          |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-15 | The maintainer's acceptance of the verifier (`scripts/provenance/`, own code on `node:crypto`): its exact commit, its trust anchor and how it is pinned, its known limits, and what the first staging showed. All conditions: release plan, section 19.8 |
| U-14 | Proof that the verifier works on this project's own staged packages. Only the first stage run can give it, so **the first staged release is for verification only** until all seven packages pass the complete check                                     |

## One-time setup

Only the maintainer can do these. Nothing in this repository does them, and the release preflight checks only the environment.

1. **Accounts.** GitHub and npm both use two-factor authentication with a passkey or security key, npm for authorization and writes. Keep the recovery codes of both offline.
2. **Private vulnerability reporting:** Settings > Advanced Security > enable. `SECURITY.md` depends on it.
3. **npm organization** `yoursearch` (free plan), with two-factor authentication required and no other members. Create it before `milestone/m5-release` merges to `main`. If the name is refused, stop: a fallback needs a new decision.
4. **Bootstrap, phase A** (below), also before that merge.
5. **Environment** `npm-publish`: required reviewer is the maintainer, "Prevent self-review" off, deployments limited to the tag rule `v*`, administrator bypass off, no secrets. Create it **before** any trusted publisher, because GitHub creates a missing environment without protection.
6. **Tag ruleset** for `v*`: restrict creations, updates, and deletions; bypass for the owner only.
7. After the merge to `main`: require actions to be pinned to a full commit SHA, and the `main` branch ruleset.
8. Before the first GitHub Release: enable release immutability.

The exact settings are in the release plan, section 9 (M-0 to M-9).

### The verifier clone

The checks before and after the approval are worth something only if the release cannot change them. So both run from a separate clone, at a commit that was reviewed on its own before the release.

1. Before the first staging, confirm which reviewed commit is the verifier, and write down its full id **outside GitHub** (in a password manager, for example). This note is the pin. Git guarantees that a commit id always means the same files. Until gate U-15 is accepted, the pin is only a candidate: it may be used for the [first staging](#first-staging-verification-only), but not for an approval. If the verifier changes after that, review and pin the new commit, and repeat the check of the staged packages with it.
2. Make the clone, outside any other checkout:

   ```sh
   git clone https://github.com/Mahipkaushal/yoursearch yoursearch-verifier
   cd yoursearch-verifier
   git switch --detach <verifier commit from your note>
   ```

   Do not install dependencies there. The scripts need only Node.js 22.18 or later, npm 11.15.0 or later (`npm stage`; Node.js 22 comes with an older one), and git.

3. Move the pin only after reading every change: `git diff <old commit> <new commit> -- scripts package.json .gitattributes`. A release that also changes the verifier is still checked with the old one.

The scripts refuse to run at another commit, at the release commit, or with local changes. That catches mistakes, not attacks: a tampered script would leave those checks out. What protects you is that you check out the id from your own note.

### Bootstrap, phase A: create the packages

npm accepts a trusted publisher only for a package that already exists. So the packages are created once, by staging placeholders that contain no code. This needs its own authorization.

1. `node scripts/make-bootstrap-tarballs.ts <new directory>` writes seven tarballs at `0.0.0-bootstrap.0`, each with a `package.json` and a README only. It contacts no registry.
2. `npm --version` must be 11.15.0 or later. Then `npm login`.
3. For each tarball: `npm stage publish --access public --tag bootstrap <tarball>`.
4. `npm stage list <package>` for each package; write down the seven stage ids.
5. `npm logout`, and check `~/.npmrc`.

**Never approve these.** If one goes live by mistake, deprecate it with `npm deprecate`. If npm rejects a name as too similar to another, stop: a rename is a new decision.

## Preparing a release

Example version: `0.1.0`.

1. Bring the local `main` up to date (`pnpm changeset status` compares with it), then `git switch -c release/v0.1.0 main`.
2. `pnpm changeset`, unless changesets with the right notes are already there. For the first release, select **all seven** packages with a `minor` bump. A package that no changeset names still gets the version, but its changelog then has no notes.
3. `pnpm changeset status --verbose` lists exactly the seven packages at `0.1.0`.
4. `pnpm version-packages`. Then `pnpm install --frozen-lockfile` must leave the lockfile unchanged. Run `pnpm release:preflight --no-tag` and `pnpm run verify`.
5. Commit `chore(release): v0.1.0`, push, and open a pull request to `main`. CI runs the preflight on `release/*` branches.
6. Merge it. **From here until the tag is pushed, nothing else merges to `main`.** The checks below count only for this exact commit.
7. Run the **CI** workflow manually on `main` (the full tier, with macOS). It must pass.
8. Run the **Release** workflow on `main` with `mode: dry-run`. Its preflight must say `release candidate`. `pipeline check` means that something is still missing; the warnings name it. The only warning that may remain is that the ref is not the tag. A warning that the environment cannot be checked must be solved before tagging, because `mode: stage` treats it as an error (U-13 in the release plan).
9. Tag that commit and push the tag. First make sure that `HEAD` is the commit you reviewed, and **write its full id down outside GitHub**. The checks below ask for it, because a tag can only be compared with something GitHub does not control.

   ```sh
   git rev-parse HEAD
   git tag -a v0.1.0 -m "v0.1.0"
   git push origin v0.1.0
   ```

### First release only: bootstrap, phase B

Do this on the day of the first staging. A new trusted publisher expires if nothing is published within **2 days**, and npm does not document whether a staging counts. So plan for the staging and the approval to finish in that window, but never skip the stop in [First staging](#first-staging-verification-only) to meet it. An expired trusted publisher can be created again (see [Recovery](#recovery)).

1. Check again that the `npm-publish` environment has all its protections. Then `npm login`.
2. For each package, configure the trusted publisher, for staging only (confirm the options with `npm trust --help` first, and never use `--allow-publish`):

   ```sh
   npm trust github <package> --file release.yml --repo Mahipkaushal/yoursearch --env npm-publish --allow-stage-publish
   ```

   npm does not check this when it saves it. A mistake shows up only in the stage run.

3. `npm stage reject <id>` for each placeholder. `npm stage list <package>` must then show nothing pending for any of the seven.

### First staging: verification only

The first real staging tests the process. **It is not an authorization to publish**, and nothing in it leads to an approval by itself. How npm stages packages of this project has not been observed yet.

1. Finish everything in [Preparing a release](#preparing-a-release), and phase B above.
2. Stage only after the maintainer has explicitly authorized this staging, and always all seven packages.
3. Do steps 1 to 5 of [Staging and verifying](#staging-and-verifying).
4. **Stop. Approve nothing**, although the script prints that the stage ids can be approved right away. Run `npm logout` when the observations below are complete.
5. Record in TD-31 what npm really did:

   | Question                                                   | How to answer it                                                                                                                                                                                                                                                                    |
   | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | Can all seven packages be staged as expected?              | The `publish` job passed, the stage record names all seven, and `npm stage list <package>` shows each of them                                                                                                                                                                       |
   | Do the stage ids and digests match the verifier's records? | Compare `approval.json` with `stage-record.json` and `digests.json`                                                                                                                                                                                                                 |
   | Is the provenance evidence there, and does it stay there?  | `verify-staged.ts` passed for all seven, and passes again some hours later with a new `--approval` file                                                                                                                                                                             |
   | Does npm's list of stagings behave as the scripts assume?  | The rejected placeholders disappeared from it, and each package then shows exactly one staging. That an **approved** staging disappears too cannot be seen before an approval: record it as open                                                                                    |
   | Does the verifier reject altered or substituted packages?  | Run it with a copy of `digests.json` in which the `integrity` values of two packages are exchanged, then with a copy of `stage-record.json` in which two `stageId` values are exchanged. Each run must end with `BLOCKED` and write no approval record. This changes nothing on npm |
   | Does the verifier reject missing or unexpected packages?   | Only the automated tests show this, because a real case would need another change on npm. If the stagings are rejected in the end, run the script once more: it must report 0 pending versions for each package                                                                     |

6. Report every difference from what this runbook or the scripts expect, and settle it before going on. If the stagings cannot be used, reject all seven.

Going on to the approval is a separate decision. It needs both [open gates](#open-gates) closed and the maintainer's explicit authorization. Then continue with step 7 of [Staging and verifying](#staging-and-verifying), which runs the check again.

## Staging and verifying

All seven packages go through these steps together. There is no partial release: both checks expect the complete set.

1. Run the **Release** workflow **on the tag** `v0.1.0` with `mode: stage`. When `publish` waits, check the tag and the commit, then approve the deployment. The run stages the seven packages; nothing is public yet.
2. From the run's summary, save two JSON blocks outside the repository: the digests as `digests.json` (job `verify`), and the stage record as `stage-record.json` (job `publish`).
3. In the [verifier clone](#the-verifier-clone), with an npm login:

   ```sh
   git fetch --tags origin
   git switch --detach <verifier commit from your note>
   node scripts/verify-staged.ts --verifier <verifier commit from your note> --commit <release commit from your note> --digests <path>/digests.json --record <path>/stage-record.json --approval <path>/approval.json
   ```

   Take both ids from your own notes, not from GitHub. The tag must be on the release commit, here and on GitHub, and the commit must be on `main`. For every package the script then requires exactly one pending staged version, the checked bytes, and complete provenance: the transparency log's inclusion proof and signed timestamp, the certificate chain, the issuer, the signature, and this repository (name and id), workflow, tag, commit, run, and the `npm-publish` environment. The manifest in each tarball must be right too.

   Only if all seven pass, the script writes `approval.json`: the stage id, digest, and log entry of each package. **Keep this file**, outside the repository and the clone. The check after the approval needs it, and nothing else can replace it once the packages are live.

4. **If anything is rejected, approve nothing** and go to [Recovery](#recovery). Compare the commit and the run it printed with your notes and with the run you approved.
5. Read the complete output and `approval.json`. All seven packages must be there and `verified`, each with the right name and version, the stage id from `stage-record.json`, the digest (`integrity`) from `digests.json`, and a log index with its signing time, which is the provenance evidence.
6. **First release: stop here** and go back to [First staging](#first-staging-verification-only). Passing for all seven is what U-14 asks for. Record the result in TD-31.
7. Approve only when all seven passed, both gates are closed, and the maintainer has authorized this publication. If more than a few minutes have passed, run the check again with a new `--approval` file, and delete the older one. Then approve each package by the **stage id it printed**. npm asks for two-factor authentication each time:

   ```sh
   npm stage approve <stage id> --registry=https://registry.npmjs.org
   ```

   npm approves every staged version on its own. A batch approval is not atomic either: one version can fail while the others go live. So approve **all seven in one session**, and do not stop at a part of them. After the first approval, do not count on running `verify-staged.ts` again: it expects all seven to be staged.

   Within that session, go through them in this order, so that no live package needs one that is not live: `@yoursearch/core`, `@yoursearch/config`, `@yoursearch/adapters`, `@yoursearch/indexing`, `@yoursearch/runtime-browser`, `@yoursearch/ui`, `yoursearch`. This is only the order of the approvals, not a release of core before the rest. Approve on npmjs.com instead only if the page shows the same stage id. Check that all seven went live. If not, see [Recovery](#recovery).

Stay logged in: the check after the approval needs it.

## After the approval

1. **Right away**, in the same [verifier clone](#the-verifier-clone) at the same commit, and still logged in to npm:

   ```sh
   git switch --detach <verifier commit from your note>
   node scripts/verify-published.ts --verifier <verifier commit from your note> --commit <release commit from your note> --approval <path>/approval.json
   ```

   Every one of the seven must be on the registry with exactly the approved bytes, as `latest`, with the manifest that its tarball holds, and with valid provenance from the very log entry that was approved. Nothing may be left in staging, and no newer version may exist. The script installs nothing and runs nothing of the release. A new version can take a few minutes to appear; then run it again.

2. **If it fails, the release has failed.** Do not go on; see [Recovery](#recovery).
3. `npm logout`, and check `~/.npmrc`.
4. Run the **Published install check** workflow on `main` with the version, the release commit from your note, and the id of the Release run (the number in its URL). It installs the packages in a new project and uses the CLI. **It does not verify the release**, because its code comes from `main`, which contains the release. It shows only that the packages work.
5. Create the GitHub Release from the tag, with the notes from the changelogs.
6. First release: on npmjs.com, set "Require two-factor authentication and disallow tokens" for each package.
7. Update the supported versions in `SECURITY.md`.

## Recovery

| Situation                                                                     | What to do                                                                                                                                                                                                                                                                                                |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The stage run failed part way                                                 | Some versions may be staged. Find them with `npm stage list <package>` for all seven (the stage record can miss the one that failed). `npm stage reject` those, then re-run the failed jobs. Use the stage record of the new attempt                                                                      |
| `verify-staged.ts` rejects a package                                          | Approve none of the seven. If the log or Sigstore could not be reached, run it again. Otherwise reject all seven stagings, record the reason, and find the cause before you stage again                                                                                                                   |
| `verify-staged.ts` says that the tag is not on the expected commit            | **Stop.** Someone may have moved the tag. Compare your note, the clone, and GitHub before anything else, and approve nothing                                                                                                                                                                              |
| "Sigstore now serves another trusted root"                                    | See [Updating the trusted root](#updating-the-trusted-root). Nothing can be verified until then                                                                                                                                                                                                           |
| "cannot check that the pinned trusted root is current"                        | Sigstore could not be reached, or its signed metadata was expired or invalid. Run it again later. If it stays, approve nothing and look for an announcement by Sigstore                                                                                                                                   |
| The fix needs a new commit                                                    | See [Moving a tag](#moving-a-tag)                                                                                                                                                                                                                                                                         |
| A trusted publisher expired                                                   | Delete it and create it again. That starts a new 2-day window                                                                                                                                                                                                                                             |
| Only some of the seven are live                                               | This is not a release yet, and `verify-published.ts` fails until all seven are live. Approve the rest: they passed the same check. If one cannot be approved, deprecate the live ones where appropriate, and release a new version of all seven                                                           |
| `verify-published.ts` finds **missing or invalid provenance**                 | The release verification has failed. Never waive it. Record it in TD-31, deprecate the affected versions where appropriate, and publish a corrective release under a new version. If npm drops the provenance of staged versions in general, staging again does not help, and another path needs approval |
| `verify-published.ts` finds other bytes, another manifest, or a newer version | **Stop, and treat it as an attack until you know better.** Somebody or something else published. Deprecate the affected versions, check the npm account, its tokens, and the trusted publishers, and record it in TD-31                                                                                   |
| `verify-published.ts` still lists a staging                                   | The approved one: its approval did not go through, so look at it on npmjs.com. Another one: approve nothing, find out who staged it, and reject it. If npm lists approved stagings in general, the script needs a reviewed change; do not skip the check                                                  |
| `approval.json` is lost, or was not written                                   | The release cannot be verified after the approval, so it counts as failed. If nothing is approved yet, run `verify-staged.ts` again. Never write the file by hand                                                                                                                                         |
| The pin had to move after the approval                                        | A new trusted root, for example. Review the new verifier as always, and run it with `--approved-by <old verifier commit from your note>`                                                                                                                                                                  |
| `verify-published.ts` or the install check cannot reach a server              | Run it again. A new version can take a few minutes to appear                                                                                                                                                                                                                                              |
| A live version is broken                                                      | Do not unpublish. `npm deprecate <package>@<version> "<reason>"`, and release a patch the same way. Move `latest` with `npm dist-tag` only if waiting for the patch is worse                                                                                                                              |
| `pnpm audit` blocks the release                                               | Update the dependency. An advisory without a fix may pass only as an exception that the maintainer approved, recorded in TD-31 with a reason and a review date                                                                                                                                            |

### Moving a tag

A release tag may be deleted and created again **only while all three hold**:

- no package is live at that version (npm's `0.0.0-stage` placeholders and earlier releases do not count);
- every staged version of it has been rejected;
- no GitHub Release exists for it.

Write down the new commit id, as for any release. Then drop the old tag in every clone, above all in the verifier clone: `git tag -d v0.1.0`, then `git fetch --tags origin`. Git never replaces a tag that already exists, and `verify-staged.ts` stops when the clone and GitHub differ. Do this only after you moved the tag yourself; otherwise that stop is an alarm.

The corrected commit goes through a pull request, a new full CI run, and a new dry run before it is tagged. Once anything is live at that version, the tag never moves: use a new version.

### Updating the trusted root

`scripts/provenance/trusted-root.json` says which Sigstore keys and certificates are trusted. The scripts ask Sigstore's repository which file is current, check the signatures and expiry dates of the answer, and stop when it is another one. They never adopt it by themselves.

**Known limit (P2, open until the maintainer accepts it with U-15):** the scripts give no complete TUF rollback protection. They check signatures and expiry dates in every run, but they remember nothing between runs. So they cannot notice when somebody serves them older metadata that is still valid, although newer metadata exists. The release plan, section 19.8, explains the risk and what a later milestone should add.

To update the trusted root:

1. Get the new `trusted_root.json` target with a TUF client that checks the repository's signatures. A plain download proves nothing. The pinned copy was authenticated with the client that npm bundles (release plan, section 19).
2. Review what changed: added logs or authorities, and end dates on old ones. Compare it with Sigstore's announcements.
3. Replace the file byte for byte, run `pnpm test`, and merge it by pull request with the reason.
4. The updated files are a new verifier, so review them and move the pin of the [verifier clone](#the-verifier-clone). A waiting release does not need a new tag: the check reads the release from its tag, not from the checked-out commit.

`scripts/provenance/tuf-root.json` is where that check starts. The scripts follow signed updates from there, so it needs replacing only when they say so (after 32 updates, or a change of the key type). Authenticate a new one the same way.
