# Review of the Release Verifier by an AI Tool of Another Company

*Record for M5 S3, 2026-12-31. The findings were checked by Claude Code, which wrote the scripts, for the maintainer. The complete report is at the end.*

*Updated on the same day: a [second review](./M5_S3_AI_REVIEW_2.md) of the changed commit is done. It corrects one statement in section 3, and the maintainer has decided on finding 1.*

| | |
| --- | --- |
| Reviewer | OpenAI ChatGPT, GPT-6, by its own statement. It is no person, and no person has reviewed the verifier |
| Commit | `a694965c2761166115e3791e21728d0479786a2f`, with the trees of `scripts/` and `scripts/provenance/` that the [brief](./M5_S3_REVIEW_BRIEF.md) names |
| Method | Reading only. No tests or programs were run, and the report says so |
| Its conclusion | **Suitable only after named changes and a fresh review of the resulting commit.** `a694965` is not used as the pin |

**In short:** the reviewer found no way around the cryptographic checks. One finding was a real gap in a script (4), and one a real gap in the runbook (5). Both are fixed. The others were known before. **The changes have not been reviewed yet, so there is still no verifier commit that could be confirmed.**

## 1. The findings and what became of them

| # | Finding | Severity in the report | Our check | Outcome |
| --- | --- | --- | --- | --- |
| 1 | No TUF rollback protection between runs | Medium, known | Right, and as documented | Nothing was changed. **Accepted by the maintainer** as a risk of the first release, after this record was written (U-15, decision 3) |
| 2 | No script can force the authorization and the assessment before an approval | High, known | Right. The approval happens on npm, where no script of ours takes part | No change. The gates of the runbook stay procedural, and are described so |
| 3 | npm's answers to an approval can be ambiguous | High, known | Right, and as documented in the [evidence note](./M5_S3_NPM_STAGE_EVIDENCE.md) | No change. The strict quarantine stays |
| 4 | `os`, `cpu`, and `libc` of the published manifest are not compared | Medium, new | **Confirmed by running it** | **Fixed** (section 2) |
| 5 | The identity of the workflow is checked, but not its content | High, new | **Partly right.** The described attack does not work, but the gap in the runbook is real | **Fixed** (section 3) |
| 6 | Partial approval and records | No finding | - | - |
| 7a | No tests for `os`, `cpu`, and `libc` | Material omission | Right | **Fixed** with finding 4 |
| 7b | The workflow tests do not compare the workflow with a reviewed version | Material omission | Right. A test in the release could not do it, because the release brings its own tests | **Fixed** with finding 5, in the verifier |
| 7c | Test helpers share the DER encoder and the provenance statement with the scripts | Known | Right | No change. The [cross-check](./M5_S3_SIGSTORE_CROSS_CHECK.md) compared both with Sigstore's library on 69 real packages, without these helpers |

**The trust files.** The reviewer compared both files with `sigstore/root-signing` and found them identical. Claude Code repeated this on 2026-12-31 with the same result: `trusted-root.json` equals `targets/trusted_root.json`, and `tuf-root.json` equals `metadata/root_history/16.root.json`. The maintainer's acceptance of the files is still open (U-15, decision 2).

## 2. Finding 4: the manifest that the registry serves

Package managers choose what to install by the registry's copy of the manifest, before they have the tarball. `registryManifestProblems` in `scripts/package-manifest.ts` compared eight fields and not `os`, `cpu`, and `libc`. So `verify-published.ts` and `verify-partial.ts` would have passed a package that npm refuses to install on some systems. It could not have changed what the tarball contains.

- **A little wider than reported:** the same was true for `acceptDependencies`, `dependenciesMeta`, `directories`, the second spelling `bundledDependencies`, and the registry's mark for a shrinkwrap file. All of them are compared now.
- **Not compared, on purpose:** fields that clients read from the tarball after they have verified it, such as `exports`, and `deprecated`, which is no part of the manifest that was packed.
- **Tests:** each field with a wrong value, a restriction that the registry leaves out, and what the registry adds by itself.
- **Checked for false alarms:** the new comparison ran on 119 real npm packages. At least 22 of them use `os`, 21 `cpu`, and 15 `libc`. 110 have no difference. The other nine have differences that the old comparison reports too, except for one package whose tarball has an unusual folder name and cannot be read by either. They come from short forms that npm writes out, such as `bin` as a plain text, and from packages with optional dependencies or native code. The packages of YourSearch have none of these.

## 3. Finding 5: the release workflow

**Why the described attack does not work.** The report assumes that `release.yml` is changed while the commit stays the same. A changed file always gives another commit id. The certificate names the commit from which the workflow ran (Fulcio's claims 10 and 19) and the commit of the source (claim 13). `verify.ts` requires the release commit for all three, and the maintainer takes that id from a note outside GitHub. Tests show that another commit in any of these claims is rejected.

**What is right.** The change can be part of the release commit itself. Then every id is right, and only reading the change helps. The runbook asked for a comparison of the verifier commit with the release commit, but only for `scripts`, `package.json`, and `.gitattributes`. The workflow was left out.

**What was changed:**

- `verify-staged.ts` stops if `release.yml` in the release commit is not byte for byte the file at the pinned verifier commit. It stops before it asks npm anything, and writes no record. So the workflow is part of what a review of the verifier covers.
- The checks after an approval do not repeat this. *Changed after the second review: they do now, for the verifier that the record names.* They need the record that `verify-staged.ts` wrote for the same commit. A newer verifier may have to check an older release, and may then contain a newer workflow.
- `RELEASING.md` includes `.github/workflows` in the comparison, and asks for it before the release is merged.

**What it costs:** every change of `release.yml`, also an update of an action by Dependabot, needs a review and a new pin before the next release.

**What it does not show:** that the rest of the release is right. The workflow builds the release from its own sources with its own scripts. Reading those changes remains the maintainer's work.

## 4. Limits of this review

- It is a review by a tool that only read the code. It is weaker than a review by a person.
- It quotes no lines of code, and it does not say whether each file of part A was read in full, although the brief asks for both. The report never mentions the files for certificates, DER, and log entries by name. The next review should answer this.
- `release.yml` was only optional context in the brief. It is part of the next review.

## 5. What is needed next

1. The changes are committed and merged, and the full CI tier passes on that commit.
2. An AI tool of another company reviews that commit: the changes since `a694965`, `release.yml` in full, and the open point of section 4.
3. The maintainer decides on the verifier commit and on the other four decisions of U-15. This record decides none of them.

## 6. The report

As the maintainer received it on 2026-12-31. Only typographic characters were replaced by plain ones. It describes the state of `a694965`.

~~~text
YourSearch release verification security review
Preliminary conclusion: not yet suitable for pinning
Repository: Mahipkaushal/yoursearch

Exact commit reviewed: a694965c2761166115e3791e21728d0479786a2f

Scripts tree: 178947108765b751b1eb0d36bb3d976cb770294a

Provenance tree: bc5d678fc0d47ef65a3449ba500696820dcefd68

The important distinction in this review is between:
1. Cryptographic provenance verification.
2. Correct identification of the release being verified.
3. Reliable evidence connecting staging, approval and publication.
4. Whether the maintainer's operational procedure actually enforces those checks.
The provenance implementation has several substantial protections. However, those protections do not automatically establish that the overall release verification process is safe.

I have kept the review read-only. No npm staging, publishing, approval, GitHub workflow initiation or repository modification has been performed.
Independent trust-file comparison
I compared both files byte-for-byte with the upstream files in sigstore/root-signing:
YourSearch file	Upstream file	Result
scripts/provenance/trusted-root.json	targets/trusted_root.json	Exact match
scripts/provenance/tuf-root.json	metadata/root_history/16.root.json	Exact match
Both matches were confirmed by comparing the complete file contents, not just the hashes. The upstream metadata identifies root version 16, expiring April 22, 2027.

There is nevertheless an important limitation: the trusted-root file contains the newer Ed25519 Rekor log, but the verifier deliberately accepts only P-256 log keys. That means provenance from the newer log cannot pass this verifier. The older Rekor log remains supported. This is a compatibility limitation, not evidence that the pinned trust files were altered.
Findings identified so far
1. TUF rollback protection is absent
Medium - Confirmed - Previously disclosed
File: scripts/provenance/tuf.ts, lines 5-12.

The verifier follows signed root updates and validates expiry, but stores no trusted metadata version or digest between executions.

An attacker controlling the TUF download path could serve an older, correctly signed metadata chain that has not expired. The verifier has no previous-run state against which to reject that rollback.

This does not let an attacker forge Sigstore signatures. It weakens the guarantee that the verifier is using the latest security metadata.

The source itself acknowledges the limitation. It remains an explicit first-release risk decision, not a newly discovered vulnerability.
2. Approval authorization and assessment are not enforced by the verifier
High - Confirmed - Operational control gap
Files:
- scripts/check-assessment.ts, lines 21-24 and 249-280.
- scripts/verify-staged.ts, lines 183-203.
- scripts/pinned-verifier.ts, lines 139-157.
The checks establish that a set of staged packages passed verification. They do not establish that the maintainer authorized the subsequent npm approval.

For example, a maintainer can run verify-staged.ts, receive a successful result, and then manually approve a different stage ID or proceed without completing the assessment.

The runbook explicitly makes these separate human controls. That transparency is good, but the controls are not machine-enforced.

This is not a cryptographic bypass in the verifier. It is a consequential operational dependency: a successful script run cannot prevent an incorrect manual approval.
3. npm approval results can be ambiguous
High - Confirmed client behaviour; registry outcome unverified
Source: docs/reviews/M5_S3_NPM_STAGE_EVIDENCE.md, particularly sections 3-7.

The evidence note describes npm 11.21.3 approval behaviour:
- A successful HTTP response with valid JSON can produce a success message even when the JSON reports failure or a pending status.
- An invalid JSON response can produce a client error after the server has returned HTTP success.
- Redirects can resend an approval POST.
- A connection failure or timeout does not prove that the registry did not complete the request.
The runbook correctly treats unclear responses as UNKNOWN and prevents further approvals in that release. That is an important safeguard.

However, the note's simulations do not establish what the real npm registry does after a lost response, delayed request or repeated approval. Those cases remain unverified and need to stay classified as such.
4. Published registry metadata is not compared in full
Medium - Confirmed by code inspection
File: scripts/package-manifest.ts, lines 262-282.
Related tests: scripts/test/release-verification.test.ts, lines 450-479.

registryManifestProblems() compares the registry's manifest with the tarball for selected fields, including dependencies, peer dependencies, binaries, engines and scripts. It does not compare os, cpu or libc.

Those fields have installation consequences: npm documents them as platform and architecture restrictions. 

npm Docs

Concrete example: suppose the signed tarball has no os restriction, but the registry serves the published version with:
{
  "os": ["!win32"],
  "cpu": ["x64"]
}


The tarball digest and provenance can still match, and the current manifest comparison does not flag those added fields. The published verifier could therefore report success while npm consumers receive different platform-selection metadata from the registry than from the package manifest.

This does not let the attacker replace the signed tarball. It is a gap in the claimed verification of the published package metadata. I recommend comparing at least os, cpu and libc, and adding negative tests for each.
5. Workflow identity is not the same as workflow integrity
High - Confirmed by code inspection
Files:
- scripts/provenance/verify.ts, lines 77-123
- scripts/release-common.ts, lines 147-174
- scripts/verify-staged.ts, lines 95-131
- RELEASING.md, lines 288-318
The provenance verifier checks the workflow identity, including its repository, workflow path, tag, commit, event, environment, runner and run identity.

However, it does not independently establish that the workflow file at that path contains the reviewed implementation.

The GitHub run check has a similar limitation. releaseRunProblems() checks the workflow path, event, tag, commit, completion status and conclusion. It does not fetch and verify the workflow contents or establish which job actually produced the staging.

There is a corresponding problem in the runbook. Its prescribed comparison between the verifier commit and release commit is:
git diff <old commit> <new commit> -- scripts package.json .gitattributes


It excludes .github/workflows.

Concrete scenario:
1. An attacker changes .github/workflows/release.yml while preserving its path and the expected repository, tag and commit identity.
2. The modified workflow stages a tarball that was not produced by the intended checked build.
3. The modified workflow supplies a digest matching that tarball and stages it with genuine GitHub OIDC provenance.
4. The provenance certificate still identifies the expected repository, workflow path, commit, tag, environment and run.
5. verify-staged.ts compares the staged bytes with the supplied digest and validates the genuine provenance. Both can succeed.
The important point is that genuine provenance does not mean the workflow implementation was trustworthy. It establishes who and what signed the evidence, not that the workflow's build and staging logic was the reviewed logic.

The protected deployment environment and human review of the release commit offer mitigation, but they do not repair this verifier gap. The runbook's prescribed comparison specifically fails to include the workflow directory.

Recommended changes: independently pin or authenticate the release workflow contents against a reviewed value; include .github/workflows in the mandatory release-to-verifier comparison; and explicitly review the workflow's build, artifact and staging logic. The workflow identity should not be treated as proof of workflow integrity.

This is the most consequential new finding in the review. It is not a break in Sigstore's cryptography; it is a gap in what the release process asks that cryptography to prove.
6. Partial approval and record handling
I reviewed verify-partial.ts, verify-published.ts, pinned-verifier.ts and their entry-point tests.

I did not identify a confirmed case where verify-partial.ts reports a mixed state as fully verified when one of its package checks fails.

The implementation distinguishes:
- A published package with no remaining staging.
- A package still listed as staged, with its recorded staging and provenance checked.
- An unclear or contradictory state, which fails.
It also refuses to treat a partial pass as permission to approve the remaining packages. Its limitation around unanswered approval requests is real, but explicitly disclosed: npm listing a staging does not prove that an earlier approval request cannot still take effect.

The record parsers enforce the seven-package order, unique staging IDs, full commit IDs, digest formats and timestamps. The verifier checkout also needs to be at the specified clean commit.

Assessment: no additional confirmed record-substitution or partial-state false-pass finding from the code inspected. The external completeness and immutability of the maintainer's records remain procedural controls.
7. Tests and hardening
Release verification tests
The test suite has meaningful negative coverage: wrong tarball bytes, missing or substituted staging, incorrect provenance, mismatched run attempts, invalid records, network failures and published-package inconsistencies.

Two omissions are material:
- The registry manifest tests do not cover os, cpu or libc, corresponding to finding 4.
- The workflow tests check structural properties of the workflow but do not independently pin its contents against a separately reviewed workflow version, corresponding to finding 5.
The synthetic Sigstore helper also imports the production DER encoder and provenance-statement builder. Its comments acknowledge this shared code. An error in either could therefore be reproduced by the test fixture rather than detected by it. The recorded public provenance fixtures are valuable independent inputs and reduce this risk, but do not remove the need to test shared components independently.

The assessment tests are thorough about malformed and contradictory fields. They cannot establish that the maintainer has discovered every open request; the assessment file is still an assertion supplied by the maintainer.
Hardening commit 9fb9bfb
No regression identified by static review
I reviewed the changes in 9fb9bfb9c8e9ba2e57fc22bfa8101de39e0d8216.

The changes improve the tests:
- Markdown and JSON adapter tests now record actual inputs reaching the unified parser instead of inferring pre-parse rejection from elapsed time.
- MDX tests count parser invocations and work against the defined budget rather than relying on machine-dependent timing.
- Browser cancellation tests clear future hold rules before releasing currently held requests, and add a case for requests arriving after release.
- The server tests explicitly cover late requests, fault clearing and closing held connections.
These are more direct assertions than the old time limits. I found no obvious weakening of the previous protections in the diff.

This is a code-inspection result, not a claim that I executed those tests.
8. Scope and method
Requested area	Coverage	Result
A - Verifier and provenance	Reviewed implementation files, trust data and interactions between the release checks	No confirmed cryptographic bypass found; workflow-integrity gap identified
B - Assessment check	Reviewed parser, outcome logic and tests	Validation is strict; completeness depends on human discovery
C - Release tests	Reviewed relevant tests and helpers	Useful coverage, with the omissions described above
D - Runbook	Reviewed approval gates, verifier clone, staging, partial approval and recovery sections	Strong operational rules, but workflow diff omission
E - npm evidence	Compared note with npm 11.21.3 source and its pinned dependency versions	Client-side claims corroborated; registry-side completion remains unverified
F - 9fb9bfb	Reviewed commit diff	No regression identified by static review
How I worked: read-only inspection of the exact GitHub commit using the GitHub connector; compared Sigstore trust files byte-for-byte with sigstore/root-signing; checked npm CLI 11.21.3 and its bundled dependency source; examined test implementations and the hardening commit.

Execution limitations: I did not install dependencies, run the 259 tests, reproduce the local npm simulations, or run CI. The reported test and CI results in the supplied brief are therefore maintainer-reported results, not independently reproduced results. I made no requests to npm's real staging or approval endpoints.

Tool and reviewer: OpenAI ChatGPT, GPT-6, December 31, 2026. I have no affiliation with YourSearch and did not write or modify its code. This is a tool-assisted review, not a review by a human security auditor.
9. Overall conclusion
Not suitable as the approved pinned verifier yet
My conclusion is suitable only after named changes and a fresh review of the resulting commit.

The provenance implementation has substantial defensive work behind it. I did not find a demonstrated way to combine valid pieces of different Rekor entries, substitute an unrelated tarball while preserving the attested digest, or bypass the certificate and signature checks through the inspected code.

However, the workflow-integrity finding prevents me from recommending this commit as the release verifier. The verifier can establish that the expected workflow identity signed the evidence without establishing that the workflow performed the reviewed build and staging process.
Priorities before the first approval
Priority	Required action
1	Resolve the workflow-integrity gap: independently pin workflow contents and include .github/workflows in the review procedure.
2	Compare os, cpu and libc between registry metadata and the package tarball. Add negative tests.
3	Explicitly accept or implement TUF rollback protection.
4	Retain the strict UNKNOWN approval quarantine and manually enforced authorization process.
5	Perform a real first staging and verify the result before authorizing any approval.
The last two are important because the scripts cannot establish the state of an unanswered approval request or prove that every external assessment is complete.
What this review does not authorize
The commit has not been approved as a verifier pin. No release gate is closed, and no staging, approval or publication is authorized. Any changes to address these findings require review of the resulting new commit.

Final recommendation: do not use a694965c2761166115e3791e21728d0479786a2f as the final first-release verifier pin in its current form.
~~~
