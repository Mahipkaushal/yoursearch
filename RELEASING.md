# Releasing YourSearch

This is the maintainer's runbook. The reasons behind each step are in [TECHNICAL_DECISIONS TD-31](docs/TECHNICAL_DECISIONS.md) and the [release plan](docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md).

How a release works: seven packages share one version and one tag. GitHub Actions builds, checks, and packs them once, then **stages** exactly those tarballs on npm through trusted publishing, with provenance and without any npm token. The contents of a staged version are not public until it is approved. Two things are public before that: the placeholder version `0.0.0-stage`, which npm itself publishes when a staging creates a new package, and the entry of the provenance in the transparency log. The maintainer verifies the staged packages locally, with a verifier that does not come from the release, and approves them with two-factor authentication. The same pinned verifier then checks what npm really published. When it passes, the publication on npm is verified, but the release is not complete yet: that needs every step in [After the approval](#after-the-approval).

This runbook describes the steps. It authorizes none of them: no merge, tag, staging, approval, publication, or GitHub Release.

Rules that never bend:

- **Approve nothing unless `scripts/verify-staged.ts` passed for all seven packages.** A green stage run, or an attestation you can see on npm or in the log, is not enough.
- **A pass of that script is evidence, not permission.** Approving needs the maintainer's explicit authorization, given after the pass. See [Approval gates](#approval-gates).
- **No release is complete until `scripts/verify-published.ts` passed for all seven packages after the approval.** Until then: no GitHub Release, no announcement, and no "released" in any document. Nothing replaces it: not npm's page, not `npm audit signatures`, and not the **Published install check** workflow, which runs the release's own code. A pass verifies the publication on npm. It does not complete the release, because the later steps in [After the approval](#after-the-approval) remain.
- **Run these scripts, `verify-partial.ts`, and `check-assessment.ts` only from the [verifier clone](#the-verifier-clone), never from the release's own files or from `main`.** Otherwise a tampered release could bring a verifier that approves it.
- **Only exit code 0 is a pass of one of these scripts.** What the screen shows is no proof, because npm's own texts are part of it. See [Running a check and reading its result](#running-a-check-and-reading-its-result).
- **Once authorized, approve only the stage ids it printed, and only within one [approval session](#one-approval-session).** The result says nothing about any other staging. After an interruption, approve nothing more in that release; see [Interrupted or partial approval](#interrupted-or-partial-approval).
- **Never delete, change, or overwrite a record** that one of the scripts wrote, the [session evidence](#the-session-evidence), or an [assessment](#open-requests-of-other-versions). An authorization may rest on it.
- **An approval request without a clear answer is `UNKNOWN`: not staged, not rejected, and not published.** Stop, never send it again, and approve no other package of that release until it is resolved. This strict quarantine of the affected release is the default, and no script has an option to leave it. It does not extend to other versions, which are assessed one by one; see [What the quarantine covers](#what-the-quarantine-covers).
- **The seven packages are one release.** All seven must pass `verify-staged.ts` before any single one may be approved. The approvals themselves are separate operations on npm, one result per package, and never atomic. If only some packages are approved or live, `@yoursearch/core` for example, that is neither a completed nor a verified YourSearch release.
- **The first staging is for verification only.** It ends before any approval; see [First staging](#first-staging-verification-only).
- Never run `changeset publish`, `changeset git-tag`, `npm publish`, or `pnpm publish`. Direct publishing is not pre-authorized, not even as a fallback.
- Every staging and every publication needs the maintainer's explicit authorization, each its own. That includes repeated stagings and corrective releases. So do the npm organization, the bootstrap (phase A), and the trusted publishers.
- Stay logged in to npm only while a step needs it. Then run `npm logout`, and check that `~/.npmrc` holds no token. A logged-in session can publish.

## Approval gates

Three gates come one after the other. **Gates A and B block every approval on npm. Gate C cannot block the first one, because its evidence exists only after an approval; it blocks the completion of the release.**

| Gate                   | Question                                                      | Blocks                                                                                |
| ---------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| A: before the approval | Is everything proven and decided that can be without one?     | Gate B, and so every approval                                                         |
| B: controlled approval | Does the maintainer authorize exactly this publication?       | Every approval                                                                        |
| C: after the approval  | Is what npm published really what was checked and authorized? | Completion of the release: no GitHub Release, no announcement, no "released" anywhere |

The open questions U-14, U-15, and U-16 of the release plan belong to them. U-14 and U-15 are part of gate A, and U-16 is the first pass of gate C. Their state is kept in TD-31, not here: close each one there. The plan, section 19.10, has the reasons.

### Gate A: before the approval

**All seven packages must pass gate A as one set before any of them is approved.** Every item below is needed, and none of them needs an approval on npm. The ids (M-1 and so on) are those of the release plan, section 9.

**1. Confirmed by hand.** No script checks these. The maintainer looks at each one and confirms it in TD-31.

- [ ] The implementation of S3 is accepted, S4 to S6 are accepted, and `milestone/m5-release` is merged to `main`. Until then the release workflow cannot run at all.
- [ ] **Private vulnerability reporting is enabled (M-1). It is a release blocker (C-2),** because `SECURITY.md` sends reporters there. The release preflight does not check it.
- [ ] Of the [One-time setup](#one-time-setup), items 1 and 3 to 6 are done: the accounts (M-0, M-2), the npm organization (M-3), phase A of the bootstrap (M-10), the `npm-publish` environment (M-5), and the tag ruleset (M-6).
- [ ] [Preparing a release](#preparing-a-release) is done. The tag is on the commit that was reviewed, and its id is noted outside GitHub.
- [ ] First release: [phase B](#first-release-only-bootstrap-phase-b) is done. The seven trusted publishers allow staging only (M-11), the placeholders are rejected, and the answer to U-3 is recorded.
- [ ] The staging had its own authorization.
- [ ] First release: the observations of the [first staging](#first-staging-verification-only) are recorded, and every difference from the expected is settled (U-14).
- [ ] Stage ids, digests, and provenance evidence of all seven were compared by hand, as in step 5 of [Staging and verifying](#staging-and-verifying) (U-14).

**2. Checked by scripts.** A green result is needed, and it covers only what is named here.

- [ ] The preflight of the **Release** workflow, in `mode: stage`: the seven versions are equal, every changelog has its entry, the package group of Changesets is right, it is not in prerelease mode, no changeset is pending, the commit is on `main`, full CI passed on exactly this commit, the tag fits the version, and the `npm-publish` environment has a reviewer, no administrator bypass, and the rule `v*`. It checks no other setting of GitHub, and nothing on npm.
- [ ] The other jobs of that run: licenses, known vulnerabilities, the packed files, their installation, and the staging.
- [ ] `verify-staged.ts` passed for **all seven packages** in one run, at the accepted verifier commit (U-14). It also checks the release run, the tag, that the release workflow is the one that was reviewed with the verifier, and that the pinned trusted root is current.

**3. The five decisions that close U-15.** They are the same five, in the same order, in TD-31 and in the release plan, section 19.8. On 2027-01-01 all but the fourth are decided, and **the fourth, the first staging, is pending**.

- [ ] **1. Verifier commit.** The exact commit is confirmed, and an independent review covers it: the review names that commit, or names another one and every difference between the two was reviewed. _For the first release_ (maintainer, 2026-12-30): a review by an AI tool of another company, together with the [cross-check with Sigstore's library](docs/reviews/M5_S3_SIGSTORE_CROSS_CHECK.md), takes the place of a review by a person. TD-31, "Review of the verifier", has the conditions. The [first](docs/reviews/M5_S3_AI_REVIEW.md), the [second](docs/reviews/M5_S3_AI_REVIEW_2.md), and the [third](docs/reviews/M5_S3_AI_REVIEW_3.md) such review (all 2026-12-31) asked for changes, which are made. The [fourth](docs/reviews/M5_S3_AI_REVIEW_4.md) (2027-01-01) covers the last ones, and found nothing that lets a wrong release pass. Only such a finding still blocks the first release (maintainer, 2026-12-31; TD-31, "Third review"). **The maintainer confirmed `5d5df0994a6a35699e9f056867c4f5b510a6ce64` on 2027-01-01** (TD-31, "Fourth review").
- [ ] **2. Trust files and pinning.** The two trust files were compared with Sigstore's copies, and they and the pinning procedure are accepted ([The verifier clone](#the-verifier-clone)). **The maintainer compared and accepted them on 2027-01-01** (TD-31, "Release candidate and decisions before the tag").
- [ ] **3. TUF rollback protection.** The missing protection (P2) is settled in one of two ways: the maintainer accepts it explicitly as a risk of the initial release, or it is implemented first. The second changes the verifier, so it needs a new candidate and a new review. _For the first release_ the maintainer accepted the risk on 2026-12-31 (TD-31, "Second review").
- [ ] **4. The first staging.** npm's staging was tried in practice in the [first staging](#first-staging-verification-only), and the maintainer regards every difference from the expected as settled.
- [ ] **5. Remaining limits.** The other known limits of the verifier are accepted. The maintainer has also read what is still unknown about npm (gate C). Reading that is no acceptance that npm behaves as assumed. _For the first release_ the maintainer accepted the limits on 2027-01-01 (TD-31, "Release candidate and decisions before the tag").

**4. Other decisions of the maintainer.** They are not part of U-15, but gate A needs them too. Both are decided (2027-01-01).

- [ ] The rules of these gates are accepted: their order, the [approval session](#one-approval-session) with its two limits, whether and how to go on after a [partial approval](#interrupted-or-partial-approval), and the rules for [requests without a clear answer](#requests-without-a-clear-answer). **The maintainer accepted them on 2027-01-01** (TD-31, "Release candidate and decisions before the tag").
- [ ] It is decided which of the settings below belong to gate A. **The maintainer decided on 2027-01-01:** only the tag ruleset (M-6) does (TD-31, "Release candidate and decisions before the tag").

U-14 closes in TD-31 with the items above that name it, and U-15 with the five decisions of group 3 and nothing else. If the verifier changes, or if something is staged again, the items that depend on it are open again.

**Four settings and their place.** The release plan intends all four before the first release (S3-D19), but names only private vulnerability reporting as a blocker. The maintainer's decision of 2027-01-01:

| Setting                 | Place                | Reason                                                                                                                                                                                                       |
| ----------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| M-6, tag ruleset        | Part of gate A       | Only a `v*` tag can reach the `npm-publish` environment, and this ruleset decides who can create one. No script checks it                                                                                    |
| M-4, Actions settings   | Recommended, no gate | The workflows already pin every action and limit their own permissions, and a test checks both. The part that enforces pinning works with this project's own reusable workflow (U-12, answered 2026-12-29)   |
| M-7, ruleset for `main` | Recommended, no gate | It protects against mistakes on `main`. What is released is one commit, which the maintainer reviewed and noted outside GitHub, with full CI on exactly that commit. The preflight and the verifier check it |
| M-9, dependency graph   | Recommended, no gate | It serves Dependabot. The release run has its own check for known vulnerabilities                                                                                                                            |

"Recommended" means: do it before the first release, and record in TD-31 whether it is done. If one is open, that alone does not block an approval. M-8 (release immutability) is no part of gate A. It is a prerequisite of the GitHub Release, see [After the approval](#after-the-approval).

### Gate B: the controlled approval

The approval is a release action, and not a part of the first staging. **It never follows from gate A by itself.** Only the maintainer can open gate B, after gate A has passed. Anything said earlier does not count, and neither does a passed script, a green workflow, or the approval of the `npm-publish` deployment.

**The authorization is an entry in TD-31, committed and pushed to GitHub before the first approval.** A branch is enough at that moment; merge it to `main` afterwards. Stage ids are no secret: the summary of the release run shows them. The entry contains:

- the exact version and the full release commit id;
- all seven stage ids, each with its package;
- the file name and the SHA-256 value of the approval record that it rests on, the **authorized record**;
- the date and time in UTC, and the sentence that the maintainer authorizes the approval of these seven stagings;
- the [assessment of open requests of other versions](#open-requests-of-other-versions): its file name, SHA-256 value, time, and outcome, which must be A or B, what was checked, and each request that it names, with version, package, stage id, status, and disposition.

It is made knowing that an approval is final: a version number can never be used again, and what gate C asks is unknown at the first release. It covers nothing else, and it is good for one approval session.

#### Open requests of other versions

**Before the authorization, the maintainer looks for open approval requests of other versions and assesses each one that is known.** An open request is one that is `UNKNOWN` ([Requests without a clear answer](#requests-without-a-clear-answer)). It can still take effect, and what that does to a newer version on npm has never been observed. The first release needs this too: the placeholders of the [bootstrap](#bootstrap-phase-a-create-the-packages) are another version.

Look at least in TD-31, in the session evidence and the resolution files of every other version, and in your own notes. Name everything that you looked at, also when it showed nothing.

**The assessment is a file of its own,** `assessment-<version>-<time>.json`, next to the approval record. The maintainer writes it, and it is never changed afterwards: a new assessment is a new file. Times are in UTC, exactly in the form shown. All fields are needed, and no others are allowed:

```json
{
  "version": "<the release to be approved>",
  "commit": "<its full commit id>",
  "assessedAt": "2026-01-16T09:00:00.000Z",
  "sources": [{ "source": "<what was checked>", "found": "<what it showed>" }],
  "finding": "REQUESTS",
  "requests": [
    {
      "version": "<the other version>",
      "package": "@yoursearch/core",
      "stageId": "<stage id>",
      "status": "UNKNOWN",
      "evidence": [{ "source": "<where this is known from>", "found": "<what it shows>" }],
      "couldAffect": true,
      "impact": "<what it could do to this release, or why it can do nothing>",
      "assessment": "<your assessment>",
      "disposition": "INSUFFICIENT_EVIDENCE",
      "assessedAt": "2026-01-16T08:50:00.000Z"
    }
  ]
}
```

- **`finding`** is `NO_REQUESTS` with an empty list, or `REQUESTS`. An empty list without that finding says nothing.
- **`requests`** names every open request that is known, also one that could not affect this release, and one that was open and has been resolved since the last release.
- **`status`** is `UNKNOWN` until one of the [two things that resolve it](#requests-without-a-clear-answer) has happened. Then it is `PUBLISHED` or `NOT_PUBLISHED`, and the evidence names it.
- **`couldAffect`** says whether the request could reasonably affect this release. In doubt, it is `true`.
- **`disposition`** is `NO_IMPACT`, `POTENTIAL_IMPACT`, or `INSUFFICIENT_EVIDENCE`. Not knowing what npm would do is insufficient evidence, and not "no impact".

**There are three outcomes:**

| Outcome | When                                                                                                               | Gate B                                               |
| ------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| A       | No request is known that could affect this release                                                                 | May go on, if everything else in gates A and B holds |
| B       | Each request that could affect it is resolved, and has no identified impact                                        | May go on, if everything else in gates A and B holds |
| C       | Anything else: a potential impact, insufficient evidence, or a request that could affect it and is still `UNKNOWN` | **Blocked.** The maintainer gives no authorization   |

**A request that could affect this release and is still `UNKNOWN` always gives C,** whatever its disposition says. Gate B then stays blocked until the request is resolved and a new assessment says so. **There is no exception,** and an [emergency override](#emergency-override) is none: it is about the release that contains the open request. Whether there should ever be one is for the maintainer to decide, and nothing here proposes it.

Check the file in the [verifier clone](#the-verifier-clone). `--approval` is the authorized record:

```sh
node scripts/check-assessment.ts --verifier <verifier commit from your note> --commit <release commit from your note> --approval <path>/<authorized record> --assessment <path>/<assessment>
```

Run it as in [Running a check and reading its result](#running-a-check-and-reading-its-result). It prints the outcome and the SHA-256 value of the file, and ends with an error for C and for a file that is incomplete, contradictory, or for another release. **It asks npm nothing, and enforces nothing.** It cannot know a request that the file does not name, or whether a statement is true. No other script reads the assessment, and nothing stops an approval without one. **This part of gate B is a rule for the maintainer,** like the rest of it.

**What the assessment does not do:** it extends the [quarantine](#what-the-quarantine-covers) to no other version, authorizes no approval in any version, shows no version to be safe, and decides nothing that is pending. Outcome C blocks the authorization of this one release because of what was found for it. An open request does not block other versions in general (maintainer, 2027-01-01).

#### One approval session

An old success message is no permission. An authorization is used in **one session**, in exactly this order. Do not skip or swap a step. If a step does not hold, approve no further package of this release.

1. **Check the authorization.** Read its entry in TD-31, as it is on GitHub. All of this must hold:
   - The release commit is the one in your note outside GitHub.
   - The verifier commit is the one accepted under U-15 in TD-31, the one in your note, and what `git rev-parse HEAD` shows in the verifier clone.
   - The seven stage ids, each with its package, are those of `stage-record.json`.
   - It is less than 24 hours old, no session has used it, and no approval request of this release is `UNKNOWN`.
   - The [assessment](#open-requests-of-other-versions) still has the SHA-256 value that TD-31 names, `check-assessment.ts` gives A or B for it, and no request of another version has become known or changed since. Otherwise the authorization is void: make a new assessment, and then a new authorization.
2. **Verify the two records.** The authorized record must still have the SHA-256 value that TD-31 names. Then run `verify-staged.ts` again, with the same digests, stage record, and folder. If it passes, it writes a new approval record, the **session record**; calculate its SHA-256 value too. The session starts with that check. If a server could not be reached, no record is written and no session has started: run it again. If it rejects anything for another reason, the authorization is void; see [Recovery](#recovery). Each package must also show a status that allows an approval (step 5 of [Staging and verifying](#staging-and-verifying)). If one does not, go on as if the records did not match: step 4, then step 8, and no approval.
3. **Compare the two records,** as below. Keep the complete output, the exit code, and the result for the next step.
4. **Create the [session evidence](#the-session-evidence) file,** with its complete head: the session start, the time limit, both records with their SHA-256 values, the fields compared, and the exact result. Create it also when the records do not match. Then go to step 8 and approve no package of this release.
5. **Write `SENT`, and only then start the approval command** for that one package, as in step 7 of [Staging and verifying](#staging-and-verifying).
6. **Write down npm's actual answer immediately,** as `CONFIRMED`, `FAILED`, or `UNKNOWN`. After `CONFIRMED`, go on with step 5 for the next package. After the seventh `CONFIRMED`, after any `FAILED` or `UNKNOWN`, and when the time limit is reached, go to step 8.
7. **Write a `NOTE`** at any time in the session for an interruption, a doubt, an unexpected answer, or anything else that matters.
8. **Close the file with `END`.** Nothing is added after that line.
9. **Calculate the SHA-256 value of the closed file.** Check also that both records still have the values in its head.
10. **Record the file name and that value in TD-31,** then commit and push. Do this for every session, also when nothing was approved.

**The comparison.** The authorized record and the session record are compared field by field:

| Field                                                                                                                                             | Rule                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `version`, `commit` (the release), `verifier`, `runId`, `runAttempt`                                                                              | Must be equal                                                      |
| For each of the seven packages, in the same order: `name`, `stageId`, `integrity` (the digest), `logIndex` (the log entry), `signedAt` (its time) | Must be equal                                                      |
| `verifiedAt`, and the file name, which contains it                                                                                                | Must differ: the session record is the later one. Nothing else may |

```sh
git diff --no-index --unified=0 <authorized record> <session record>
```

The output must show `verifiedAt` as the only change. That is one line with `-`, the time of the authorized record, and one with `+`, the time of the session record, which must be the later one. Git ends with the exit code 1 because of that change. On Windows it may also warn about line endings, which does not matter here. No output at all means that the same file was given twice.

Still in step 3, compare the entry in TD-31 with the two records: the file name and the SHA-256 value are those of the authorized record, and the version, the release commit, and all seven stage ids are those of the session record. If anything else differs, or if anything in gate A has changed, the authorization does not apply. No script makes these comparisons.

**Keep both records.** The entry in TD-31 always names the authorized record, and the session record never takes its place. [After the approval](#after-the-approval), use the session record.

**The time limits,** all in UTC:

| Limit      | From                                                                                                       | To                                                                                                                                                                                                                                       |
| ---------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 24 hours   | The time written in the authorization. It must be later than the `verifiedAt` of the authorized record     | The `verifiedAt` of the session record, which must be later than the authorization. The time of the push does not count, but the push must come before the first approval                                                                |
| 30 minutes | The `verifiedAt` of the session record. That is the **start** of the check, so its own duration counts too | npm's confirmation of each approval, by the time that the maintainer writes down when it appears. Start none that may not be confirmed in time. One that is not confirmed by then is an [interruption](#interrupted-or-partial-approval) |

The session ends earlier when an approval fails or gives an unexpected answer, when you are interrupted, or when you are in doubt. When it has ended, the authorization is used up, also if nothing was approved. If nothing was approved, start again with a new check and a new authorization. If at least one package was approved, or if you cannot tell, see [Interrupted or partial approval](#interrupted-or-partial-approval).

**These limits are controls of the maintainer's process.** They are not limits of npm, and neither npm nor any script enforces them. `verifiedAt` is operational evidence only: it comes from the clock of the computer that ran the check, nobody else confirms it, and whoever can change the file can change the time. It is not proof of when the check ran, or that the result is fresh. If the clock was wrong or was changed, treat the limits as exceeded.

#### The session evidence

One text file for each session, in the folder of the approval records: `session-<version>-<time of the session record>.txt`, with the time as in the name of that record. The maintainer writes it during the session.

**It is an operational append-only record: the procedure keeps it so, and not the file itself.** It is a plain text file, and anyone who can write to the folder can change it. The rule is to add lines at the end only, and never to change or remove one. Correct a mistake with a new line that says so. The SHA-256 value in TD-31 shows a change that is made after the session, but none that was made before.

**Never overwrite an existing file.** Create it with a command that refuses to: `(set -C; : > <file>)` in Git Bash or another POSIX shell, or `New-Item -ItemType File <file>` in PowerShell, without `-Force`. If the name exists already, stop and find out why.

```text
APPROVAL SESSION - add lines at the end only - all times in UTC, by the maintainer's clock
Version            0.1.0
Release commit     <full id>
Verifier commit    <full id>
Authorization      TD-31, <time written there>, pushed with commit <full id>
Authorized record  <file name>
  sha256           <64 hexadecimal digits>
Session record     <file name>
  sha256           <64 hexadecimal digits>
Assessment         <file name>, outcome <A or B>
  sha256           <64 hexadecimal digits>
Session start      <verifiedAt of the session record>
Session limit      <session start + 30 minutes>
File created       <time>
Fields compared    version, commit, verifier, runId, runAttempt, verifiedAt;
                   of each package: name, stageId, integrity, logIndex, signedAt
Comparison         MATCH, only verifiedAt differs    (or: NO MATCH, <what differs>)
<the complete output of the git diff command, and its exit code>
TD-31 entry        MATCH, file name, sha256, version, commit, seven stage ids    (or: NO MATCH, ...)

<time>  SENT       @yoursearch/core  <stage id>
<time>  CONFIRMED  @yoursearch/core  <stage id>  npm: "<its complete answer>"
<time>  SENT       @yoursearch/config  <stage id>
<time>  FAILED     @yoursearch/config  <stage id>  npm: "<its complete answer>"
<time>  UNKNOWN    @yoursearch/config  <stage id>  npm: "<what it showed>" or no answer; <what happened>
<time>  NOTE       <interruption, doubt, correction, anything unexpected>
<time>  END        <n> of 7 confirmed, <n> failed, <n> unknown; <why the session ended>
```

The event lines are examples of every type. A real session never goes on after `FAILED` or `UNKNOWN`, and has one result for each `SENT`.

- **`SENT` is written before the command is started,** so that no request can be forgotten when the answer does not come. Every `SENT` needs exactly one of the three results after it.
- **`CONFIRMED`** only if the command ended with exit code 0 and npm said that exactly this stage id was approved. In npm 11.21.3 that line is `Staged package <stage id> approved and published successfully.` npm's client prints it after any successful answer that is valid JSON, without reading what the answer says. So it shows that the registry accepted the request, and does not verify the publication.
- **`FAILED`** only if npm itself clearly refused this request, for example because of a wrong one-time password.
- **Everything else is `UNKNOWN`:** a timeout, a lost connection, a server error (any HTTP 5xx, whatever its text says), no answer, a command that was interrupted, or a message that can be read in two ways. In doubt, it is `UNKNOWN`.
- `FAILED` and `UNKNOWN` end the session.
- **One command counts as one request here,** also when npm asks for the second factor in between. On the network that is two: npm refuses the first one and asks for the second factor, and the client then sends it again with that. The result to write down is the one of the last answer.
- **Start the command once, by hand.** npm 11.21.3 does not repeat an approval request by itself after an error, a timeout, or a lost connection (read in its source, and tried against a local stand-in for the registry; release plan, section 19.11). But a shell loop, a wrapper script, or a second start of the command does send it again, so use none of them. And the client knows nothing about the registry: **a request that ended with an error may still take effect there later.**
- **The times are evidence recorded by the maintainer.** npm's client shows no time with its answer (read in the source of 11.21.3), so this file does not contain a time of npm, and must not claim one. They show how the session was conducted, and prove nothing about npm's clock.
- Copy npm's answer as it is, but **never a one-time password, a token, or a login link**.
- The SHA-256 values: `sha256sum <file>` in Git Bash or on Linux, `shasum -a 256 <file>` on macOS, `Get-FileHash <file>` in PowerShell.
- Keep the authorized record, the session record, every partial record, and this file together, unchanged. A new session gets a new file.
- **If the session is interrupted,** by a crash or a closed terminal for example, keep the file as it is. Add a `NOTE` with what happened and when it was noticed, `UNKNOWN` for a `SENT` that has no result, and `END`. Then do steps 9 and 10. Never start the session again, and never delete the file or begin another one in its place.
- What becomes known after `END` never goes into this file. It goes into TD-31, and for an `UNKNOWN` request into its own [resolution file](#requests-without-a-clear-answer).
- In a session after a [partial approval](#interrupted-or-partial-approval), the partial record that the new authorization names and the one of the repeated check take the places of the two records. The fields compared are then all fields of the partial record, and only `checkedAt` may differ. The original session record is named as well, with its SHA-256 value.

### Gate C: after the approval

Only real answers of npm for the approved packages count here. **Tests, stand-ins for npm, and packages of other projects never close this gate.**

- The published bytes of all seven packages have the digests that were checked while they were staged.
- npm serves the expected provenance for each of them, from the log entry that was checked before.
- The approved stagings are gone from `npm stage list`, and nothing else is left there.
- `verify-published.ts` passed for all seven packages. It checks the three points above and more, and none of them can be waived.
- What else the first approval showed about npm is recorded in TD-31, and so is what stays unknown, for example how the 2 days of a new trusted publisher are counted (U-11).

If it fails, the release has failed, although the packages are live. Follow [Recovery](#recovery). Nothing is released again by itself: **a corrective release is a new release. It needs its own authorization for the staging, and then gates A and B with an authorization of its own.** It does not have to wait for U-16, which its own gate C can close.

**Later releases** use the same order. Each needs its own authorized staging, its own passed `verify-staged.ts`, its own [assessment of other versions](#open-requests-of-other-versions), its own authorization of the approval, and its own passed `verify-published.ts`. The one-time items of gate A are only checked again. The decisions under U-15 stay valid until the verifier or its trust files change.

## One-time setup

Only the maintainer can do these. Nothing in this repository does them, and the release preflight checks only the environment.

1. **Accounts.** GitHub and npm both use two-factor authentication with a passkey or security key, npm for authorization and writes. Keep the recovery codes of both offline.
2. **Private vulnerability reporting:** Settings > Advanced Security > enable. `SECURITY.md` depends on it.
3. **npm organization** `yoursearch` (free plan), with two-factor authentication required and no other members. Create it before `milestone/m5-release` merges to `main`. If the name is refused, stop: a fallback needs a new decision.
4. **Bootstrap, phase A** (below), also before that merge.
5. **Environment** `npm-publish`: required reviewer is the maintainer, "Prevent self-review" off, deployments limited to the tag rule `v*`, administrator bypass off, no secrets. Create it **before** any trusted publisher, because GitHub creates a missing environment without protection.
6. **Tag ruleset** for `v*`: restrict creations, updates, and deletions; bypass for the owner only.
7. Recommended before the first release, but [no condition of an approval](#gate-a-before-the-approval): Actions settings and dependency graph (M-4, M-9). After the merge to `main`: require actions to be pinned to a full commit SHA, and the `main` branch ruleset (M-7).
8. Before the first GitHub Release, and not needed for an approval on npm: enable release immutability (M-8).

The exact settings are in the release plan, section 9 (M-0 to M-9).

### The verifier clone

The maintainer accepted this procedure on 2027-01-01, after comparing the two trust files (step 3). Both belong to U-15, in [gate A](#gate-a-before-the-approval).

The checks before and after the approval are worth something only if the release cannot change them. So both run from a separate clone, at a commit that was reviewed on its own before the release.

1. Before the first staging, confirm which reviewed commit is the verifier, and write down its full id **outside GitHub** (in a password manager, for example). This note is the pin. Git guarantees that a commit id always means the same files. The confirmed one is in [gate A](#gate-a-before-the-approval); use your own note, and not that text. The release plan, section 19.10, says what a commit needs to be confirmed. Until U-15 is closed, the pin is only a candidate: it may be used for the [first staging](#first-staging-verification-only), but not for an approval. If the verifier changes after that, review and pin the new commit, and repeat the check of the staged packages with it.
2. Make the clone, outside any other checkout:

   ```sh
   git clone https://github.com/Mahipkaushal/yoursearch yoursearch-verifier
   cd yoursearch-verifier
   git switch --detach <verifier commit from your note>
   ```

   Do not install dependencies there. The scripts need only Node.js 22.18 or later, npm 11.15.0 or later (`npm stage`; Node.js 22 comes with an older one), and git.

3. Compare the two trust files in the clone with Sigstore's own copies in the GitHub repository `sigstore/root-signing`, and write both SHA-256 values into your note:

   | File in `scripts/provenance/` | Copy in `sigstore/root-signing`                                                                 |
   | ----------------------------- | ----------------------------------------------------------------------------------------------- |
   | `tuf-root.json`               | `metadata/root_history/<version>.root.json`, with the version in the release plan, section 19.2 |
   | `trusted-root.json`           | `targets/trusted_root.json`                                                                     |

   The values in this repository are no independent source: whoever could change the files could change them too. If `trusted_root.json` differs, see [Updating the trusted root](#updating-the-trusted-root).

4. Before the first staging, and before every later release, run the `git diff` of step 5 between the pin and the release commit, and read every change. It shows how the release is built and staged, and the provenance cannot judge that: it only names the commit.
   - **`.github/workflows/release.yml` changed:** the pin has to move first. `verify-staged.ts` stops if this file in the release is not the one at the verifier commit. Review the change, also if it only updates an action, and pin a commit that contains it. That cannot be the release commit itself, so merge such a change before the release.
   - **Anything else changed:** the check still runs with the pinned verifier. Decide whether the change belongs in the verifier; if so, review it and move the pin.
5. Move the pin only after reading every change: `git diff <old commit> <new commit> -- .github/workflows scripts package.json .gitattributes`. A release that also changes the verifier's scripts is still checked with the old ones.

The scripts refuse to run at another commit, at the release commit, or with local changes. That catches mistakes, not attacks: a tampered script would leave those checks out. What protects you is that you check out the id from your own note.

#### Running a check and reading its result

The scripts print texts that come from npm, GitHub, and Sigstore. Such a text can contain control characters that make the terminal hide an error, or show a "passed" that the script never printed. **So send the output to a file, and let only the exit code say whether the check passed.** This applies to `verify-staged.ts`, `verify-partial.ts`, `verify-published.ts`, and `check-assessment.ts`. The commands in this runbook leave the ending out. Add it each time, with a new file name, outside the repository and the verifier clone.

In Git Bash, and on macOS and Linux:

```sh
node scripts/<script> <options> > <path>/<new output file> 2>&1; echo "exit code: $?"
```

In Windows PowerShell:

```powershell
node scripts/<script> <options> > <path>/<new output file> 2>&1; "exit code: $LASTEXITCODE"
```

1. **`exit code: 0` is a pass. Anything else is none,** whatever the file says. A pass still authorizes nothing.
2. Then read the file in an editor that shows control characters, such as VS Code. Do not use `cat`, `type`, or `Get-Content`, which send them to the terminal again. PowerShell may add lines with `NativeCommandError` around a warning; they say nothing about the result.
3. **If the file contains control characters, stop,** also with exit code 0. The scripts print none themselves. Treat it as an attack until you know better.
4. Keep the file with the records.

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
6. Make the comparison of [The verifier clone](#the-verifier-clone), step 4, between the pin and this branch. Then merge it. **From here until the tag is pushed, nothing else merges to `main`.** The checks below count only for this exact commit.
7. Run the **CI** workflow manually on `main` (the full tier, with macOS). It must pass.
8. Run the **Release** workflow on `main` with `mode: dry-run`. Its preflight must say `release candidate`. `pipeline check` means that something is still missing; the warnings name it. The only warning that may remain is that the ref is not the tag. A warning that the environment cannot be checked must be solved before tagging, because `mode: stage` treats it as an error (U-13 in the release plan).
9. Tag that commit and push the tag. First make sure that `HEAD` is the commit you reviewed, and **write its full id down outside GitHub**. The checks below ask for it, because a tag can only be compared with something GitHub does not control.

   ```sh
   git rev-parse HEAD
   git tag -a v0.1.0 -m "v0.1.0"
   git push origin v0.1.0
   ```

### First release only: bootstrap, phase B

Do this on the day of the first staging. A new trusted publisher expires if nothing is published within **2 days**, and npm does not document whether a staging counts. So plan for the staging and the approval to finish in that window, but never skip the stop in [First staging](#first-staging-verification-only) to meet it. Whether the expiry affects versions that are already staged is not documented either. If the window passes, see [Recovery](#recovery).

1. Check again that the `npm-publish` environment has all its protections. Then `npm login`.
2. For each package, configure the trusted publisher, for staging only (confirm the options with `npm trust --help` first, and never use `--allow-publish`):

   ```sh
   npm trust github <package> --file release.yml --repo Mahipkaushal/yoursearch --env npm-publish --allow-stage-publish
   ```

   npm does not check this when it saves it. A mistake shows up only in the stage run.

3. `npm stage reject <id>` for each placeholder. `npm stage list <package>` must then show nothing pending for any of the seven.
4. Record in TD-31 whether npm's `0.0.0-stage` placeholder is still there, and with which dist-tag (U-3): `npm view <package> dist-tags --registry=https://registry.npmjs.org`. This can be seen only now, because the approval may change it. The answer itself blocks nothing.

### First staging: verification only

The first real staging tests the process. **It is not an authorization to publish**, and nothing in it leads to an approval by itself. How npm stages packages of this project has not been observed yet. **A pass covers the staging and the check before the approval only.** It does not validate the approval, the publication, or the check after them.

1. Finish everything in [Preparing a release](#preparing-a-release), and phase B above.
2. Stage only after the maintainer has explicitly authorized this staging, and always all seven packages.
3. Do steps 1 to 5 of [Staging and verifying](#staging-and-verifying).
4. **Stop. Approve none of the seven.** The script says so too: its pass authorizes nothing. Run `npm logout` when the observations below are complete.
5. **Observed in this staging:** record in TD-31 what npm and the verifier really did:

   | Question                                                        | How to answer it                                                                                                                                                                                                                                                                    |
   | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | Can all seven packages be staged as expected?                   | The `publish` job passed, the stage record names all seven, and `npm stage list <package>` shows each of them                                                                                                                                                                       |
   | Do the stage ids and digests match the verifier's records?      | Compare the approval record with `stage-record.json` and `digests.json`                                                                                                                                                                                                             |
   | Is the provenance evidence there, and does it stay there?       | `verify-staged.ts` passed for all seven, and passes again some hours later, which adds a second record                                                                                                                                                                              |
   | Does npm's list of stagings behave as the scripts assume?       | The rejected placeholders disappeared from it, and each package then shows exactly one staging. Note every word that npm shows as `status`, when, and what it means, as step 5 of [Staging and verifying](#staging-and-verifying) asks                                              |
   | Does the verifier reject inputs that do not match the stagings? | Run it with a copy of `digests.json` in which the `integrity` values of two packages are exchanged, then with a copy of `stage-record.json` in which two `stageId` values are exchanged. Each run must end with `BLOCKED` and write no approval record. This changes nothing on npm |

   Keep two other kinds of statements apart from these, and never record them as observed:

   - **Shown by automated tests only,** with stand-ins for npm and GitHub: that `verify-staged.ts` rejects missing, unexpected, and tampered packages on npm, that `verify-published.ts` rejects a wrong publication, and everything about `verify-partial.ts` and `check-assessment.ts`. One case can still be observed: if the stagings are rejected in the end, run `verify-staged.ts` once more. It must say for each package that npm lists 0 stagings.
   - **Unknown until a separately authorized approval (gate C):** whether approving a stage id publishes exactly the staged bytes, as `latest`; whether npm then serves the provenance; whether the approved staging disappears from `npm stage list`; and whether `verify-published.ts` passes on a real publication of this project.

6. Report every difference from what this runbook or the scripts expect, and settle it before going on. If the stagings cannot be used, reject all seven.

Going on to the approval is a separate decision. It needs [gate A](#gate-a-before-the-approval) passed, with U-14 and U-15 closed, and then the maintainer's explicit authorization ([gate B](#gate-b-the-controlled-approval)). It does not need the answers that only an approval can give. Then continue with [One approval session](#one-approval-session), which runs the check again.

## Staging and verifying

All seven packages are staged and verified as a complete set, because both checks expect it. The approvals in step 7 are separate operations, one for each package. They may start only after all seven passed and the maintainer has authorized them.

1. **Every staging needs the maintainer's explicit authorization first,** for this version and commit: the first one, a repeated one, and the one of a later or corrective release. Then run the **Release** workflow **on the tag** `v0.1.0` with `mode: stage`. When `publish` waits, check the tag and the commit, then approve the deployment. The run stages the seven packages. Their contents are not public yet; npm's `0.0.0-stage` placeholders and the log entries of the provenance are.
2. Make a folder for this release, outside the repository and the verifier clone. Save two JSON blocks from the run's summary there: the digests as `digests.json` (job `verify`), and the stage record as `stage-record.json` (job `publish`).
3. In the [verifier clone](#the-verifier-clone), with an npm login:

   ```sh
   git fetch --tags origin
   git switch --detach <verifier commit from your note>
   node scripts/verify-staged.ts --verifier <verifier commit from your note> --commit <release commit from your note> --digests <path>/digests.json --record <path>/stage-record.json --save-to <path>
   ```

   Run it as in [Running a check and reading its result](#running-a-check-and-reading-its-result). Take both ids from your own notes, not from GitHub. The tag must be on the release commit, here and on GitHub, and the commit must be on `main`. Its `release.yml` must be the one at the verifier commit. For every package the script then requires that npm lists exactly one staging, the recorded one, with the checked bytes and complete provenance: the transparency log's inclusion proof and signed timestamp, the certificate chain, the issuer, the signature, and this repository (name and id), workflow, tag, commit, run, and the `npm-publish` environment. The manifest in each tarball must be right too.

   Only if all seven pass, the script writes an **approval record** into the folder `--save-to`: `approval-<version>-<time>.json`, with the time in UTC. It holds the version, the release commit, the verifier commit, the run, the time of the check (`verifiedAt`), and for each package the stage id, the digest, the log entry, and its signing time. Despite its name it approves nothing: it is evidence of what passed.

   **Keep every record,** also when a later run adds another one. The script never replaces a file: if the name exists already, it stops with an error. The check after the approval needs the record, and nothing else can replace it once the packages are live.

4. **If anything is rejected, approve none of the seven** and go to [Recovery](#recovery). Compare the commit and the run it printed with your notes and with the run you approved.
5. If the exit code is 0, read the complete output and the approval record. All seven packages must be there and `verified`, each with the right name and version, the stage id from `stage-record.json`, the digest (`integrity`) from `digests.json`, and a log index with its signing time, which is the provenance evidence.

   The line `on npm` shows npm's own word for the state of the staging. The script does not interpret it. npm checks a new staging itself first, and showed `validating` for the placeholders right after they were staged. **Only a word whose meaning is known allows an approval:**

   - **`validating`:** wait, and run the check again.
   - **Any other word, or `no status`:** stop, until you know from npm that a staging in this state can be approved: from its documentation, its support, or its website, which offers no approval while a version is validating. Record the word, what it means, and the source in TD-31. After that it is known, for later releases too.

   This must hold for all seven packages before every approval, also when a session starts and after an interruption. The script does not enforce it.

6. **First release: stop here** and go back to [First staging](#first-staging-verification-only). Passing for all seven is the main condition of U-14. Record the result in TD-31.
7. Approve only in an [approval session](#one-approval-session): [gate A](#gate-a-before-the-approval) has passed, the maintainer has then authorized this publication ([gate B](#gate-b-the-controlled-approval)), and the check was repeated and compared. Approve each package by its authorized **stage id**. Write `SENT` into the [session evidence](#the-session-evidence) before each command, and the result after it. npm asks for two-factor authentication each time:

   ```sh
   npm stage approve <stage id> --registry=https://registry.npmjs.org
   ```

   **No package may be approved before all seven have passed.** After that, npm still approves every staged version on its own. It offers no atomic approval of several packages: the batch action on npmjs.com also gives each version its own result, and one can fail while others go live. So a partly approved release can happen, and it is not a complete release. To avoid it, plan the time for **all seven in one session**. After the first approval, `verify-staged.ts` cannot pass again, because it expects all seven to be staged; `verify-partial.ts` checks that state. **If anything interrupts the session, or a request gets no clear answer, stop.** Do not approve the rest because of the earlier pass; go to [Interrupted or partial approval](#interrupted-or-partial-approval).

   Within that session, go through them in this order, so that no live package needs one that is not live: `@yoursearch/core`, `@yoursearch/config`, `@yoursearch/adapters`, `@yoursearch/indexing`, `@yoursearch/runtime-browser`, `@yoursearch/ui`, `yoursearch`. This is only the order of the approvals, not a release of core before the rest. Approve on npmjs.com instead only if the page shows the same stage id. Check that npm confirmed all seven.

Stay logged in: the check after the approval needs it.

### Interrupted or partial approval

This applies when at least one package was approved, or may have been, and the session ended before npm confirmed all seven. **Approve nothing more in this release.** The earlier pass and its authorization no longer count. Nothing here continues by itself, and nothing is retried automatically.

1. **Close the session,** with steps 7 to 10 of [One approval session](#one-approval-session): the result of every request that was sent, npm's last answer, the reason for the stop, `END`, and the SHA-256 value in TD-31. Keep every record; the session record is the evidence that all seven passed together. Do not reject, stage, or deprecate anything yet. **If any request is `UNKNOWN`, continue with [Requests without a clear answer](#requests-without-a-clear-answer).**
2. **Check all seven together,** from the same verifier clone at the same commit, as in [Running a check and reading its result](#running-a-check-and-reading-its-result):

   ```sh
   node scripts/verify-partial.ts --verifier <verifier commit from your note> --commit <release commit from your note> --approval <path>/<session record> --save-to <path>
   ```

   Every package must be in exactly one of two states, and pass the complete check for it. The script prints the second one as `listed as staged`, because it means no more than that:

   | State       | What npm must show                                                                                            | What is then checked                                                         |
   | ----------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
   | `published` | This version is on the registry, and no staging of the package is listed                                      | Everything that `verify-published.ts` requires of a package                  |
   | `staged`    | The registry answers without this version and without a newer one, and exactly the recorded staging is listed | Everything that `verify-staged.ts` requires of a package, against the record |

   Each run writes a new **partial record**, `partial-<version>-<time>.json`, with the state, stage id, digest, log entry, and problems of each of the seven, and the SHA-256 value of the session record. It is written for a failure too; only `"passed": true` is a pass. Keep every one. It is evidence, it authorizes nothing, and it cannot replace the approval record.

3. **If it does not pass, stop. There is no further approval in this release,** and no other way to reach one:

   - If a server could not be reached, or if npm confirmed an approval only a few minutes ago, run it again.
   - If it says that nothing is published, npm confirmed nothing, and no request is `UNKNOWN`, reject nothing yet and start again with `verify-staged.ts` and a new authorization. If it says that all seven are published, go to [After the approval](#after-the-approval).
   - Otherwise **escalate:** record the output and the partial record in TD-31, and go to [Recovery](#recovery). The maintainer decides there about the packages that are live, and the version is given up. Do not explain the failure away, compare by hand instead, or change the script to make it pass. A changed verifier cannot take over in the middle: the script refuses a record by another one.

   How npm really answers in this state has never been observed; only automated tests with stand-ins show it. Any answer that is not one of the two rows fails. It also fails when npm does not give all stagings that are left the same `status`. The script does not know what such a word means, so it only stops. **But `staged` means only that npm lists the staging.** The script cannot see that an approval request for it is still open.

4. **Compare the states with the session evidence.** Every package must fit one of these rows:

   | State in the partial record | What the session evidence must say                                                       |
   | --------------------------- | ---------------------------------------------------------------------------------------- |
   | `published`                 | `CONFIRMED`, or an `UNKNOWN` that this very check now resolves                           |
   | `staged`                    | No request was ever sent for it, or `FAILED`. **Never `UNKNOWN`,** and never `CONFIRMED` |

   A live package for which no request was ever sent is an attack until you know better. If any package fits no row, there is no further approval in this release.

5. **The maintainer decides,** and records it in TD-31 like an authorization in [gate B](#gate-b-the-controlled-approval):

   - **Go on.** This is possible only when no request of this release is `UNKNOWN`, and needs a **new explicit authorization.** It names the version, the release commit, all seven stage ids, which of them are live and which may still be approved, the file names and SHA-256 values of the session record and of the partial record that it rests on, the reason for the interruption, the [assessment of other versions](#open-requests-of-other-versions) as in gate B, and the time in UTC. It is used as in [One approval session](#one-approval-session), with `verify-partial.ts` in the place of `verify-staged.ts`: run it again, compare the two partial records, and start a new file of session evidence. Only `checkedAt` may differ, and it is also what the 24 hours and the 30 minutes are counted with. If this session is interrupted too, begin again with step 1.
   - **Give up this version.** Record the reason in TD-31. Reject the stagings that are left, but none whose request is `UNKNOWN`. Deprecate the live packages where appropriate, and release a new version of all seven. That is a corrective release, with gates A and B of its own. Giving up the version settles no `UNKNOWN` request. An open one has to be assessed for the corrective release before that is authorized, and can block it: [Open requests of other versions](#open-requests-of-other-versions).

6. When all seven are live, continue with [After the approval](#after-the-approval), with the session record of the first session. Only `verify-published.ts`, for all seven, closes gate C. A pass of `verify-partial.ts` never does.

This is the only case in which a package may be approved although `verify-staged.ts` cannot pass any more. All seven did pass together before the first approval, U-14 and U-15 are closed, `verify-partial.ts` has passed twice, and the maintainer has decided again. **The maintainer decided on 2027-01-01 that this is allowed,** under exactly these conditions (TD-31, "Release candidate and decisions before the tag"). Each case still needs its own new authorization.

#### Requests without a clear answer

A request to approve was sent, and npm did not say clearly what became of it: a timeout, a lost connection, a server error, a missing answer, a closed terminal, or a message that can be read in two ways. **The state of that package is then `UNKNOWN`,** whatever any list shows.

**The policy is strict quarantine of the affected release,** the one that contains the request. It is the default for every release:

1. An unresolved `UNKNOWN` approval request blocks every further approval in that release.
2. The approval request is never sent again.
3. Giving up the version is not assumed to resolve the request.
4. The affected stage id is monitored for as long as the request is open.
5. All operational evidence is preserved: every record, the session evidence, the resolution file, and npm's answers.
6. npm's support is contacted when the state cannot be established conclusively.
7. A success message of `npm stage reject` is no proof that the staging was finally rejected.
8. Only a verified publication, or authoritative evidence of a final state of exactly this stage id, resolves `UNKNOWN`.

The rest of this section says how to follow these rules. The only way around rule 1 is an [emergency override](#emergency-override), which is a decision of its own and no option of any script.

##### What the quarantine covers

| Scope                                                                | State                                                                                                                                                |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The affected release:** the version that contains the open request | **Strict quarantine.** Nothing more is approved in it while the request is `UNKNOWN` (rule 1)                                                        |
| **Other versions,** a corrective release included                    | **No general block** (maintainer, 2027-01-01). Each one needs its own assessment. That rule 1 does not cover them does not make them safe to approve |

**Another version is assessed for itself, under its own authorization and evidence.** The open request may still take effect, during the approvals of the other version or after them. What npm then does with a dist-tag such as `latest` has never been observed. So [gate B](#open-requests-of-other-versions) of the other version needs an assessment of the open request, and stays blocked when the request could affect that version. That is a finding about one release. It is no quarantine of other versions.

> **No script can detect this.** npm gives no reliable sign of an approval request without an answer. The scripts see only what npm shows for the one version that they check, and a package with such a request can look exactly like one for which none was sent. `verify-staged.ts` and `verify-partial.ts` can both pass then. They also do not know whether a request of another version is open. `verify-staged.ts` and `verify-partial.ts` print this limit in every completed run, and `verify-published.ts` when it fails. **So the stop is a rule for the maintainer, and nothing enforces it.**

**While a request is `UNKNOWN`:**

- **Never count the package as staged, rejected, or published.** The approval may still take effect later.
- **Do not send the request again,** by hand or by a script.
- **Do not approve any other package of this release** (rule 1).
- **Another version is neither blocked by rule 1 nor cleared by it.** Gate B of that version needs an [assessment](#open-requests-of-other-versions) of the open request first, and stays blocked if the request could affect it.
- Do not reject this staging. What a rejection does to an approval that is under way is not documented. npm 11.21.3 also repeats a rejection by itself, up to two times by default, after a server error or a lost connection.
- The authorization is used up, and stays so.

**Only two things resolve it.** Each must be about exactly this package, version, and stage id:

| What counts                                                                                                                                                                                                                  | Result                                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| The publication is verified: `verify-partial.ts`, run as in step 2 above, reports the package as `published, verified`, or `verify-published.ts` reports it as `verified`. Both check the published bytes and the provenance | It was published                                                                                             |
| Authoritative evidence of a final state: npm confirms explicitly, for this stage id, that it can never be published any more, for example because it was rejected or cancelled. The answer of npm's support is an example    | It was not published, and will not be. The seven can then no longer be completed, so the version is given up |

**Nothing else counts,** in particular none of these:

- time that has passed;
- that npm still lists the staging, or lists it no longer;
- the `status` of the staging, or any other ordinary answer about its state;
- that the version is not on the registry;
- that npm calls the request failed, but the staging can still be approved;
- that npm calls the package approved, but its publication is not verified;
- the message of `npm stage reject`, whatever it says. npm 11.21.3 prints its success message after any successful answer, without reading what the answer says. An error is no proof of the opposite either, because the first of several repeated requests may have worked.

**What to do:**

1. Close the session, as in step 1 above. The request stays `UNKNOWN` in that file for good.
2. Create `resolution-<version>-<time>.txt` in the same folder, with the rules of the [session evidence](#the-session-evidence). Its head names the package, version, stage id, and session file. Write every later observation into it, with the time and the source.
3. Run `verify-partial.ts` as in step 2 above. It only reads, so it can be repeated at any time.
4. **If that does not resolve it, escalate.** Record the open request in TD-31, and contact npm's support: ask for the final state of this stage id. Save the answer next to the records.
5. **Keep monitoring as long as the request is not resolved,** at least once a day. Look at `npm view <package> versions --json --registry=https://registry.npmjs.org` and `npm stage list <package>`. If the version appears, run the check of step 3 again. If the version was given up, deprecate the package too.
6. When one of the two rows above holds, write the result into the file and close it with `END`. Record its SHA-256 value in TD-31. Then go on with step 2 of [Interrupted or partial approval](#interrupted-or-partial-approval).

**If the state cannot be established, it stays `UNKNOWN`.** The maintainer can still give up the version. That is a decision about the release and not about the request: **the package may still go live later,** so the monitoring goes on, and nothing else of this release is approved. A corrective release can be prepared. Whether it can be authorized while the request is open depends on its own [assessment](#open-requests-of-other-versions). The quarantine of the affected release has no time limit. npm documents no way to cancel an approval request, or to make sure that it will not take effect, so this runbook offers none. Do not end the quarantine by treating the request as failed.

#### Emergency override

If npm never settles a request, the maintainer can decide to go on with approvals in the affected release although it is open. **This is a separate decision for one case. It is not part of the policy, it is not authorized in advance, and it is not known to be safe.** It is no part of the normal release flow, and an override for one release clears no other: it is no exception from the [assessment](#open-requests-of-other-versions) that gate B of another version needs. No script has an option for it, and none may get one. The scripts check and print the same with it and without it.

It is an entry in TD-31, committed and pushed before any further approval. All six points are needed:

- [ ] **Explicit authorization** by the maintainer, for this case only, with the date and time in UTC.
- [ ] **The exact package, version, and stage id** of every request that is `UNKNOWN`, and exactly what may be approved in spite of it.
- [ ] **The reason for going on,** and why waiting for npm is worse. It says what was tried, and what npm's support answered.
- [ ] **An assessment of a delayed publication:** what happens if the open request takes effect during the further approvals, after them, or months later, and who will notice.
- [ ] **An assessment of conflicts between versions and dist-tags:** a staged version occupies its version number, and its dist-tag was fixed when it was staged. So a late publication of the old version may move `latest` away from a newer one. Whether npm does that has never been observed. The assessment says how it would be noticed and corrected.
- [ ] **The residual risk, stated and accepted** by the maintainer in the same entry.

The override changes only one thing: the open request no longer blocks the approvals that the entry names. Where this runbook asks that no request of this release is `UNKNOWN`, that then means none except those named in the entry. It resolves nothing. The request stays `UNKNOWN`, it is still never sent again, and the monitoring goes on. Gates A and B, the session rules, and both checks apply as always. In particular, it does not make a [partial approval](#interrupted-or-partial-approval) pass: `verify-partial.ts` still has to.

## After the approval

When npm has confirmed all seven approvals and no request of this release is `UNKNOWN` any more, step 1 verifies the publication on npm, which is [gate C](#gate-c-after-the-approval). The release is complete only when all steps are done.

1. Without delay, in the same [verifier clone](#the-verifier-clone) at the same commit, and still logged in to npm:

   ```sh
   git switch --detach <verifier commit from your note>
   node scripts/verify-published.ts --verifier <verifier commit from your note> --commit <release commit from your note> --approval <path>/<session record>
   ```

   Run it as in [Running a check and reading its result](#running-a-check-and-reading-its-result). This matters most here: the script writes no record, so nothing but the exit code shows a pass.

   Every one of the seven must be on the registry with exactly the recorded bytes, as `latest`, with the manifest that its tarball holds, and with valid provenance from the very log entry that was recorded. Nothing may be left in staging, and no newer version may exist, not even a prerelease. The `release.yml` of the release must be the one at the verifier commit that the record names. The script installs nothing and runs nothing of the release. A new version can take a few minutes to appear; then run it again.

2. **If it fails, the release has failed.** Do not go on; see [Recovery](#recovery). If it passes, the publication is verified, and the steps below remain. First release: record in TD-31 what npm did, as gate C asks, and close U-16 there.
3. `npm logout`, and check `~/.npmrc`.
4. Run the **Published install check** workflow on `main` with the version, the release commit from your note, and the id of the Release run (the number in its URL). It installs the packages in a new project and uses the CLI. **It does not verify the release**, because its code comes from `main`, which contains the release. It shows only that the packages work.

   First release, right after this: test the installation from npm in browsers too, as `scripts/consumer-journey.ts` does with the tarballs. **This is open:** the script cannot install from the registry yet (TD-31, "M5 S4 implementation"). Record the result in TD-31.

5. Check that release immutability is enabled (M-8). **It is a prerequisite of this step.** Then create the GitHub Release from the tag, with the notes from the changelogs.
6. First release: on npmjs.com, open **Settings** of each package. Under "Publishing access", choose "Require two-factor authentication and disallow bypass 2fa tokens", and confirm with **Update Package Settings**. (npm's documentation calls it "disallow tokens".) Trusted publishing keeps working.
7. Update the supported versions in `SECURITY.md`, and for the first release also the status in `README.md`.

The documentation site is separate, and the release is complete without it. To update the site, run the **Documentation site** workflow (`pages.yml`) on `main`.

## Recovery

| Situation                                                                     | What to do                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The stage run failed part way                                                 | Some versions may be staged. Find them with `npm stage list <package>` for all seven (the stage record can miss the one that failed). `npm stage reject` those. Re-running the failed jobs stages again, so it needs a new authorization of the staging. Then use the stage record of the new attempt                                                                                                                                                                                                                                                 |
| `verify-staged.ts` rejects a package                                          | Approve none of the seven. If the log or Sigstore could not be reached, run it again. If an approval request of this release is `UNKNOWN`, follow [Requests without a clear answer](#requests-without-a-clear-answer) first. Otherwise reject all seven stagings, record the reason, and find the cause. Staging again needs a new authorization                                                                                                                                                                                                      |
| `verify-staged.ts` says that the tag is not on the expected commit            | **Stop.** Someone may have moved the tag. Compare your note, the clone, and GitHub before anything else, and approve none of the seven                                                                                                                                                                                                                                                                                                                                                                                                                |
| "release.yml of the release is not the one that was reviewed"                 | Approve none of the seven. Compare the file in the two commits. If you did not expect the change, treat it as an attack. If it is a change that nobody has reviewed yet, review it, move the pin ([The verifier clone](#the-verifier-clone), step 5), and check the staged packages again. **If a check after an approval says this, stop:** `verify-staged.ts` cannot have passed at that verifier commit, so the record or a commit id is wrong. Approve nothing more, compare the ids with your note, and if they are right, treat it as an attack |
| "Sigstore now serves another trusted root"                                    | See [Updating the trusted root](#updating-the-trusted-root). Nothing can be verified until then                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| "cannot check that the pinned trusted root is current"                        | Sigstore could not be reached, or its signed metadata was expired or invalid. Run it again later. If it stays, approve none of the seven and look for an announcement by Sigstore                                                                                                                                                                                                                                                                                                                                                                     |
| The fix needs a new commit                                                    | See [Moving a tag](#moving-a-tag)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| A trusted publisher expired                                                   | Delete it. Create a new one only when something has to be staged, now or for the next release, because that starts a new 2-day window. npm does not document what the expiry means for versions already staged: assume nothing, and record what happens                                                                                                                                                                                                                                                                                               |
| An approval request got no clear answer                                       | **Stop.** The package is `UNKNOWN`: not staged, not rejected, and not published. Do not send the request again, approve nothing else in this release, and follow [Requests without a clear answer](#requests-without-a-clear-answer). If npm cannot settle it, it stays `UNKNOWN`, also when the version is given up, and the monitoring goes on. In this release, only an [emergency override](#emergency-override) allows another approval. Other versions: [Open requests of other versions](#open-requests-of-other-versions)                     |
| Only some of the seven are live                                               | This is not a release. Approve nothing more in it, and follow [Interrupted or partial approval](#interrupted-or-partial-approval). The packages that are left are never approved because of the earlier pass. If `verify-partial.ts` does not pass, none of them is approved at all: record what is live, find the cause, and give up the version as described there                                                                                                                                                                                  |
| `verify-published.ts` finds **missing or invalid provenance**                 | The release verification has failed. Never waive it. Record it in TD-31, and deprecate the affected versions where appropriate. A corrective release gets a new version and passes gates A and B like any other. If npm drops the provenance of staged versions in general, staging again does not help, and another path needs approval                                                                                                                                                                                                              |
| `verify-published.ts` finds other bytes, another manifest, or a newer version | **Stop, and treat it as an attack until you know better.** Somebody or something else published. Deprecate the affected versions, check the npm account, its tokens, and the trusted publishers, and record it in TD-31                                                                                                                                                                                                                                                                                                                               |
| `verify-published.ts` still lists a staging                                   | The recorded one: this does not show that its approval failed. If npm did not confirm the approval clearly, see [Requests without a clear answer](#requests-without-a-clear-answer); otherwise treat it as a [partial approval](#interrupted-or-partial-approval). Another one: approve nothing until you know who staged it, and reject it. If npm lists approved stagings in general, the script needs a reviewed change; do not skip the check                                                                                                     |
| The approval record is lost, or was not written                               | The release cannot be verified after the approval, so it counts as failed. If nothing is approved yet, run `verify-staged.ts` again; an authorization that rested on the lost record has to be given again. Never write the file by hand                                                                                                                                                                                                                                                                                                              |
| The pin had to move after the approval                                        | A new trusted root, for example. Review the new verifier as always, and run it with `--approved-by <old verifier commit from your note>`. Never take that id from the record: the script cannot know which commit was reviewed                                                                                                                                                                                                                                                                                                                        |
| `verify-published.ts` or the install check cannot reach a server              | Run it again. A new version can take a few minutes to appear. The scripts also refuse every redirect, and then say `fetch failed`: if that stays while the address works in a browser, do not change the script; it needs a reviewed change                                                                                                                                                                                                                                                                                                           |
| A live version is broken                                                      | Do not unpublish. `npm deprecate <package>@<version> "<reason>"`, and release a patch: a new version, with gates A and B of its own. Move `latest` with `npm dist-tag` only if waiting for the patch is worse                                                                                                                                                                                                                                                                                                                                         |
| `pnpm audit` blocks the release                                               | Update the dependency. An advisory without a fix may pass only as an exception that the maintainer approved, recorded in TD-31 with a reason and a review date                                                                                                                                                                                                                                                                                                                                                                                        |

### Moving a tag

A release tag may be deleted and created again **only while all three hold**:

- no package is live at that version (npm's `0.0.0-stage` placeholders and earlier releases do not count);
- every staged version of it has been rejected, `npm stage list <package>` no longer shows any of them (the message of `npm stage reject` alone is no proof), and no approval request for it is `UNKNOWN`;
- no GitHub Release exists for it.

Write down the new commit id, as for any release. Then drop the old tag in every clone, above all in the verifier clone: `git tag -d v0.1.0`, then `git fetch --tags origin`. Git never replaces a tag that already exists, and `verify-staged.ts` stops when the clone and GitHub differ. Do this only after you moved the tag yourself; otherwise that stop is an alarm.

The corrected commit goes through a pull request, a new full CI run, and a new dry run before it is tagged. Staging it needs a new authorization, and gates A and B start again. Once anything is live at that version, the tag never moves: use a new version.

### Updating the trusted root

`scripts/provenance/trusted-root.json` says which Sigstore keys and certificates are trusted. The scripts ask Sigstore's repository which file is current, check the signatures and expiry dates of the answer, and stop when it is another one. They never adopt it by themselves.

**Known limit (P2 risk of the initial release; accepted by the maintainer on 2026-12-31 for the first release):** the scripts give no complete TUF rollback protection. They check signatures and expiry dates in every run, but they remember nothing between runs. So they cannot notice when somebody serves them older metadata that is still valid, although newer metadata exists. The maintainer either accepts this explicitly, or has the protection implemented before the first approval; otherwise it is planned as later hardening. The release plan, section 19.8, explains the risk.

To update the trusted root:

1. Get the new `trusted_root.json` target with a TUF client that checks the repository's signatures. A plain download proves nothing. The pinned copy was authenticated with the client that npm bundles (release plan, section 19).
2. Review what changed: added logs or authorities, and end dates on old ones. Compare it with Sigstore's announcements.
3. Replace the file byte for byte, run `pnpm test`, and merge it by pull request with the reason.
4. The updated files are a new verifier, so review them and move the pin of the [verifier clone](#the-verifier-clone). A waiting release does not need a new tag: the check reads the release from its tag, not from the checked-out commit.

`scripts/provenance/tuf-root.json` is where that check starts. The scripts follow signed updates from there, so it needs replacing only when they say so (after 32 updates, or a change of the key type). Authenticate a new one the same way.
