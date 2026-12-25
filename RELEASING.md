# Releasing YourSearch

This is the maintainer's runbook. The reasons behind each step are in [TECHNICAL_DECISIONS TD-31](docs/TECHNICAL_DECISIONS.md) and the [release plan](docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md).

How a release works: seven packages share one version and one tag. GitHub Actions builds, checks, and packs them once, then **stages** exactly those tarballs on npm through trusted publishing, with provenance and without any npm token. A staged version is not public. The maintainer verifies the staged packages locally and approves them on npmjs.com with two-factor authentication.

Rules that never bend:

- **Approve nothing unless `scripts/verify-staged.ts` passed for all seven packages.** A green stage run, or an attestation you can see on npm or in the log, is not enough.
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
9. Tag that commit and push the tag:

   ```sh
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
3. In a clean checkout of the tag, with dependencies installed and an npm login:

   ```sh
   git fetch --tags
   git switch --detach v0.1.0
   pnpm install --frozen-lockfile
   node scripts/verify-staged.ts --digests <path>/digests.json --record <path>/stage-record.json
   ```

   For every package it requires exactly one pending staged version, the checked bytes, and complete provenance: the transparency log's inclusion proof and signed timestamp, the certificate chain, the issuer, the signature, and this repository, workflow, tag, commit, and run.

4. **If anything is rejected, approve nothing** and go to [Recovery](#recovery).
5. **First release:** passing here is what U-14 asks for. Record the result in TD-31, and approve only after the maintainer has closed both open gates.
6. Approve the seven versions on npmjs.com. One by one, the order is `@yoursearch/core`, `@yoursearch/config`, `@yoursearch/adapters`, `@yoursearch/indexing`, `@yoursearch/runtime-browser`, `@yoursearch/ui`, `yoursearch`, so that no live package needs one that is not live. A batch approval is not atomic: check that all seven went live.
7. `npm logout`, and check `~/.npmrc`.

## After the approval

1. **The same day**, run the **Release verification** workflow with the version and the id of the Release run (the number in its URL). It checks the bytes, `latest`, the internal versions, and the complete provenance of all seven packages on the registry, then installs them in a new project and uses the CLI.
2. If it fails, go to [Recovery](#recovery).
3. Create the GitHub Release from the tag, with the notes from the changelogs.
4. First release: on npmjs.com, set "Require two-factor authentication and disallow tokens" for each package.
5. Update the supported versions in `SECURITY.md`.

## Recovery

| Situation                                                         | What to do                                                                                                                                                                                                                                                                                                |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The stage run failed part way                                     | Some versions may be staged. Find them with `npm stage list <package>` for all seven (the stage record can miss the one that failed). `npm stage reject` those, then re-run the failed jobs. Use the stage record of the new attempt                                                                      |
| `verify-staged.ts` rejects a package                              | Approve none of the seven. If the log or Sigstore could not be reached, run it again. Otherwise reject all seven stagings, record the reason, and find the cause before you stage again                                                                                                                   |
| "Sigstore now serves another trusted root"                        | See [Updating the trusted root](#updating-the-trusted-root). Nothing can be verified until then                                                                                                                                                                                                           |
| The fix needs a new commit                                        | See [Moving a tag](#moving-a-tag)                                                                                                                                                                                                                                                                         |
| A trusted publisher expired                                       | Delete it and create it again. That starts a new 2-day window                                                                                                                                                                                                                                             |
| Only some of the seven are live                                   | Approve the rest: they passed the same check. If one cannot be approved, deprecate the live ones where appropriate, and release a new version of all seven                                                                                                                                                |
| Release verification finds **missing or invalid provenance**      | The release verification has failed. Never waive it. Record it in TD-31, deprecate the affected versions where appropriate, and publish a corrective release under a new version. If npm drops the provenance of staged versions in general, staging again does not help, and another path needs approval |
| Release verification fails because the registry could not respond | Re-run it. A new version can take a few minutes to appear                                                                                                                                                                                                                                                 |
| A live version is broken                                          | Do not unpublish. `npm deprecate <package>@<version> "<reason>"`, and release a patch the same way. Move `latest` with `npm dist-tag` only if waiting for the patch is worse                                                                                                                              |
| `pnpm audit` blocks the release                                   | Update the dependency. An advisory without a fix may pass only as an exception that the maintainer approved, recorded in TD-31 with a reason and a review date                                                                                                                                            |

### Moving a tag

A release tag may be deleted and created again **only while all three hold**:

- no package is live at that version (npm's `0.0.0-stage` placeholders and earlier releases do not count);
- every staged version of it has been rejected;
- no GitHub Release exists for it.

The corrected commit goes through a pull request, a new full CI run, and a new dry run before it is tagged. Once anything is live at that version, the tag never moves: use a new version.

### Updating the trusted root

`scripts/provenance/trusted-root.json` says which Sigstore keys and certificates are trusted. The scripts stop when Sigstore serves a different one, and they never adopt it by themselves. To update it:

1. Get the new `trusted_root.json` target with a TUF client that checks the repository's signatures. A plain download proves nothing. The pinned copy was authenticated with the client that npm bundles (release plan, section 19).
2. Review what changed: added logs or authorities, and end dates on old ones. Compare it with Sigstore's announcements.
3. Replace the file byte for byte, run `pnpm test`, and merge it by pull request with the reason. A waiting release does not need a new tag: run `verify-staged.ts`, or the Release verification workflow, from the updated `main`. Both read the release from its tag, not from the checked-out commit.
