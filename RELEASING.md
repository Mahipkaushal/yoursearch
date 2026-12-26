# Releasing YourSearch

This is the maintainer's runbook. The reasons behind each step are in [TECHNICAL_DECISIONS TD-31](docs/TECHNICAL_DECISIONS.md) and the [release plan](docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md).

How a release works: seven packages share one version and one tag. GitHub Actions builds, checks, and packs them once, then **stages** exactly those tarballs on npm through trusted publishing, with provenance and without any npm token. A staged version is not public. The maintainer verifies the staged packages locally, with a verifier that does not come from the release, and approves them with two-factor authentication. The same pinned verifier then checks what npm really published. Only after that is the release complete.

Rules that never bend:

- **Approve nothing unless `scripts/verify-staged.ts` passed for all seven packages.** A green stage run, or an attestation you can see on npm or in the log, is not enough.
- **No release is complete until `scripts/verify-published.ts` passed for all seven packages after the approval.** Until then: no GitHub Release, no announcement, and no "released" in any document. Nothing replaces it: not npm's page, not `npm audit signatures`, and not the **Published install check** workflow, which runs the release's own code.
- **Run both scripts only from the [verifier clone](#the-verifier-clone), never from the release's own files or from `main`.** Otherwise a tampered release could bring a verifier that approves it.
- **Approve only the stage ids it printed, right after it passed.** The result says nothing about any other staging.
- Never run `changeset publish`, `changeset git-tag`, `npm publish`, or `pnpm publish`. Direct publishing is not pre-authorized, not even as a fallback.
- Every publication needs the maintainer's explicit authorization, and so do the npm organization, the bootstrap (phase A), and the trusted publishers.
- Stay logged in to npm only while a step needs it. Then run `npm logout`, and check that `~/.npmrc` holds no token. A logged-in session can publish.

## Open gates

These block the first approval. Close each one in TD-31, not here.

| Gate | What is missing                                                                                                                                                                                                      |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-15 | The maintainer's acceptance of how the verifier checks Sigstore evidence: own code on `node:crypto`, and a pinned copy of Sigstore's trusted root (`scripts/provenance/`)                                            |
| U-14 | Proof that the verifier works on this project's own staged packages. Only the first stage run can give it, so **the first staged release is for verification only** until all seven packages pass the complete check |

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

1. When gate U-15 is accepted, write down the full id of the accepted commit **outside GitHub** (in a password manager, for example). This note is the pin. Git guarantees that a commit id always means the same files.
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

Do this on the day of the release. A new trusted publisher expires if nothing is published within **2 days**, so staging and approval must both finish in that window.

1. Check again that the `npm-publish` environment has all its protections. Then `npm login`.
2. For each package, configure the trusted publisher, for staging only (confirm the options with `npm trust --help` first, and never use `--allow-publish`):

   ```sh
   npm trust github <package> --file release.yml --repo Mahipkaushal/yoursearch --env npm-publish --allow-stage-publish
   ```

   npm does not check this when it saves it. A mistake shows up only in the stage run.

3. `npm stage reject <id>` for each placeholder. `npm stage list <package>` must then show nothing pending for any of the seven.

## Staging and verifying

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
5. **First release:** passing here is what U-14 asks for. Record the result in TD-31, and approve only after the maintainer has closed both open gates.
6. If more than a few minutes have passed, run the check again with a new `--approval` file, and delete the older one. Then approve each package by the **stage id it printed**. npm asks for two-factor authentication each time:

   ```sh
   npm stage approve <stage id> --registry=https://registry.npmjs.org
   ```

   The order is `@yoursearch/core`, `@yoursearch/config`, `@yoursearch/adapters`, `@yoursearch/indexing`, `@yoursearch/runtime-browser`, `@yoursearch/ui`, `yoursearch`, so that no live package needs one that is not live. Approve on npmjs.com instead only if the page shows the same stage id. Check that all seven went live.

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
| Only some of the seven are live                                               | Approve the rest: they passed the same check. If one cannot be approved, deprecate the live ones where appropriate, and release a new version of all seven                                                                                                                                                |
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

`scripts/provenance/trusted-root.json` says which Sigstore keys and certificates are trusted. The scripts ask Sigstore's repository which file is current, check the signatures and expiry dates of the answer, and stop when it is another one. They never adopt it by themselves. To update it:

1. Get the new `trusted_root.json` target with a TUF client that checks the repository's signatures. A plain download proves nothing. The pinned copy was authenticated with the client that npm bundles (release plan, section 19).
2. Review what changed: added logs or authorities, and end dates on old ones. Compare it with Sigstore's announcements.
3. Replace the file byte for byte, run `pnpm test`, and merge it by pull request with the reason.
4. The updated files are a new verifier, so review them and move the pin of the [verifier clone](#the-verifier-clone). A waiting release does not need a new tag: the check reads the release from its tag, not from the checked-out commit.

`scripts/provenance/tuf-root.json` is where that check starts. The scripts follow signed updates from there, so it needs replacing only when they say so (after 32 updates, or a change of the key type). Authenticate a new one the same way.
