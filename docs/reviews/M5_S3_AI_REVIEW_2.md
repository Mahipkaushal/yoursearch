# Second Review of the Release Verifier by an AI Tool of Another Company

*Record for M5 S3, 2026-12-31. The findings were checked by Claude Code, which wrote the scripts, for the maintainer. The complete report is at the end. The [first review](./M5_S3_AI_REVIEW.md) was of an earlier commit.*

*Updated on the same day: a [third review](./M5_S3_AI_REVIEW_3.md) of the changed commit is done. It covers `provenance/verify.ts` in full.*

| | |
| --- | --- |
| Reviewer | OpenAI ChatGPT, GPT-6, by its own statement. It is no person, and no person has reviewed the verifier |
| Commit | `0168d9adf1f811773dba252978405f632e8e91c2`, the merge of the changes after the first review |
| Asked for | The changes since `a694965`, all of `release.yml`, and every file of the verifier from the first to the last line |
| Method | Reading only, through a connector to GitHub. It could not make a clone, so it ran no tests, and says so |
| Its conclusion | **Not suitable for pinning yet.** It calls itself a partial review. `0168d9a` is not used as the pin |

**In short:** the reviewer again found no way around the cryptographic checks. Both of its findings are right about the code, and both are fixed. **It could not confirm that it read `provenance/verify.ts` in full, so the review is not complete, and the changes made since need a review too.** There is still no verifier commit that could be confirmed.

## 1. The findings and what became of them

| # | Finding | Severity in the report | Our check | Outcome |
| --- | --- | --- | --- | --- |
| 1 | The checks after an approval do not require the reviewed release workflow | High | **Confirmed by running it.** We rate it medium (section 2) | **Fixed** |
| 2 | Newer prerelease versions are not reported | Medium | **Right, but it was intended.** We rate it low (section 3) | **Changed:** they are reported now |

**The known limits that it lists** are the documented ones. On the missing TUF rollback protection, the maintainer decided on the same day (section 5).

## 2. Finding 1: the workflow after an approval

`verify-staged.ts` stops unless `release.yml` in the release commit is the file that was reviewed with the verifier. `verify-published.ts` and `verify-partial.ts` did not repeat this. They relied on the approval record, which `verify-staged.ts` writes only after a pass. But that record is a plain file. It says that a check passed, and cannot prove it.

**Confirmed:** with a record that named a verifier whose workflow differs from the one in the release, `verify-staged.ts` refused, and the other two scripts passed.

**Why we rate it lower:** the record is on the maintainer's computer, which the threat model does not cover, or the maintainer writes it by hand, which the runbook forbids. Complete provenance of the bytes, for this repository, workflow, tag, commit, and run, is checked again in any case. Only the comparison with the digests of the `verify` job is not repeated. The reviewed workflow makes that comparison itself before it stages anything.

**What was changed:** every check that reads an approval record now makes the comparison itself, before it asks npm anything. That includes `check-assessment.ts`. It uses the verifier commit that the record names, as the reviewer proposed, and not the one that runs. So a newer verifier with a newer workflow can still check an older release. The maintainer names both commits on the command line, from their own notes.

**This corrects the first record.** Its section 3 says that the later checks do not need the comparison, because a newer verifier may contain a newer workflow. That was no good reason: the verifier of the record is known.

**What it does not do:** it does not make the record authentic. A forged one can still claim that `verify-staged.ts` ran. What it can no longer do is bring a release through that was built by a workflow nobody reviewed.

## 3. Finding 2: newer prerelease versions

After `0.1.0`, a version such as `0.1.1-beta.0` on npm was not reported. A test said so on purpose, but the runbook only said that no newer version may exist.

- **Why we rate it low:** npm's own version library does not choose a prerelease for ranges such as `^0.1.0`, `>=0.1.0`, or `*`, and `latest` is checked separately.
- **Why it is reported now:** YourSearch publishes no prereleases, so a newer one is a sign that somebody else published. The runbook says to treat that as an attack.
- **Also changed:** a version that has no readable form counts as newer, because nothing shows that it is older. Before, it was ignored.
- **Not reported:** a prerelease of the released version itself, such as `0.1.0-beta.1`. It comes before `0.1.0`, as the placeholders do.
- **Very large numbers,** which the report also names, were no gap: npm's library does not accept such a version, and our check reports it as newer.

## 4. Limits of this review

- **`provenance/verify.ts` was not read in full, or it is not known.** Its first part was cut off, and the reviewer does not vouch for it. This is the file that ties all parts of the provenance check together. The first review did not say which files it had read in full either. The [cross-check with Sigstore's library](./M5_S3_SIGSTORE_CROSS_CHECK.md) covers this file, but the author of the scripts did it.
- **It read the other 13 files of the verifier and `release.yml` in full,** by its own statement. The request also asked for one quoted line from each file, as a sign that it was read. The report has none.
- **It ran no tests,** and some test files were cut off. It could not say whether the new comparison of the manifest has a test for every field. It has: see "rejects a registry manifest that is not the one in the tarball" in `release-verification.test.ts`.
- It did not check the id of the `scripts/provenance/` tree. The id is right, and has not changed since `a694965`.

## 5. The maintainer's decision on the TUF rollback protection

**Accepted on 2026-12-31 as a risk of the first release.** This is decision 3 of U-15 (TD-31, "Second review"). The other four are open.

## 6. What is needed next

1. The changes are committed and merged, and the full CI tier passes on that commit.
2. An AI tool of another company reviews that commit: the changes since `0168d9a`, `provenance/verify.ts` from the first to the last line, and the release tests. The files are attached, so that none is cut off.
3. The maintainer decides on the verifier commit and on the rest of U-15. This record decides none of that.

## 7. The report

As the maintainer received it on 2026-12-31. Only typographic characters were replaced by plain ones. It describes the state of `0168d9a`.

~~~text
YourSearch release verification - security review
Partial review - not approved for pinning
Review date: 31 December 2026
Repository: Mahipkaushal/yoursearch
Reviewer: OpenAI, ChatGPT GPT-6
Review method: Static source inspection using the GitHub repository connector.

I found an important weakness in how the post-approval verification scripts establish that the workflow was reviewed. There is also a version-comparison weakness.

I cannot honestly certify this as the complete security audit you requested because I could not complete local checkout and test execution. The findings below distinguish source-traced problems from untested concerns.
1. Commit and repository identification
The GitHub API confirmed the requested commit.
Item	Identifier	Result
Commit	0168d9adf1f811773dba252978405f632e8e91c2	Confirmed
Root tree	323fc0e5e94cc23732a2e502ffd9d5378a7ff49d	Confirmed
scripts/ tree	0dbce481139db15b264d9fd9ab6cdf0a647e621d	Confirmed
scripts/provenance/ tree	bc5d678fc0d47ef65a3449ba500696820dcefd68	Supplied identifier; not independently rechecked
release.yml blob	c3c7e4dc543aafc192d8283acaa2cbce819105cc	Confirmed
The comparison against a694965c2761166115e3791e21728d0479786a2f reports 11 commits ahead.

The relevant changes include:
- scripts/package-manifest.ts
- scripts/pinned-verifier.ts
- scripts/verify-staged.ts
- scripts/check-packages.ts
- Release verification tests
- Workflow tests
- RELEASING.md
2. Method and execution limitations
I used the GitHub connector to retrieve source files at the exact requested commit.

I also attempted the requested local Git checkout. It failed because the execution environment could not resolve github.com.

Consequently:
Activity	Result
Exact commit identification	Completed
Source inspection	Completed for most requested files
Release workflow inspection	Retrieved in two line ranges
Comparison with earlier commit	Completed at file-change level
Earlier AI review	Inspected after examining the principal implementation
Full test suite	Not executed
Independent exploit reproduction	Not executed
Local Git tree verification	Not completed
npm staging/publishing	Not performed
Workflow initiation or approval	Not performed
One important qualification: the first retrieval of scripts/provenance/verify.ts was truncated. I retrieved its later portion separately, but cannot certify that I independently inspected every line of its first portion. Some test-file retrievals were also truncated.

I therefore will not claim a complete, independently executed audit.
3. Important finding: workflow review is not carried forward securely
High - confirmed by source tracing
This is the most important issue I identified.
What the new implementation does correctly
In scripts/pinned-verifier.ts, the new function compares the release workflow against the workflow in the pinned verifier checkout.

The relevant implementation is:
export function assertReviewedWorkflow(release: string): void {
  const [reviewed, released] = ['HEAD', release].map((commit) =>
    git('ls-tree', '--full-tree', commit, '--', RELEASE_WORKFLOW),
  );
  if (reviewed === '') throw new Error(`this verifier has no ${RELEASE_WORKFLOW}`);
  if (released !== reviewed) {
    throw new Error(
      `${RELEASE_WORKFLOW} of the release is not the one that was reviewed with this verifier. See RELEASING.md, "The verifier clone".`,
    );
  }
}


verify-staged.ts calls this function:
assertReleaseCommit(record.version, commit);
assertReviewedWorkflow(commit);
const runProblems = await releaseRunProblems(
  record.runId,
  record.version,
  commit,
);


This is correctly positioned before npm staging verification and before writing the approval record.

The comparison uses Git tree entries, rather than comparing a workflow filename or trusting the workflow's own claims.

I found no source-traced way to make this particular comparison accept a different workflow blob.
Where the protection breaks down
The other two verification scripts do not call assertReviewedWorkflow():
- scripts/verify-published.ts
- scripts/verify-partial.ts
They instead use recordedRelease().

That function checks the approval record's claimed verifier:
if (approval.verifier !== author || approval.verifier === commit) {
  throw new Error(
    `the approval record is by verifier ${approval.verifier}, expected ${author}`,
  );
}


It also checks the release commit, tag, run and trusted root.

However, it does not establish that the approval record was actually produced by a successful execution of verify-staged.ts.

The approval record is ordinary JSON written to disk. Its verifier field is data, not a cryptographic signature.
Example input
Consider this sequence:
1. A release commit contains a modified release.yml.
2. That workflow stages packages using different build or staging logic.
3. The workflow still runs at the expected repository, tag, commit and workflow path.
4. Genuine GitHub OIDC and Sigstore provenance are produced.
5. Someone supplies a syntactically valid approval record claiming that the pinned verifier checked the release.
6. The record contains the corresponding package digests, staging identifiers and log indexes.
The subsequent verification scripts validate the release provenance and package bytes, but do not repeat the workflow-integrity comparison.

The provenance can be genuine while the workflow implementation is not the reviewed one.

This is particularly relevant to verify-partial.ts, because its result can be used during recovery to decide whether remaining packages can be approved.

Why this matters: the record's assertion that verification happened is not independently authenticated.
Recommended correction
The post-approval scripts should establish the workflow relationship using the original verifier commit recorded in the approval record.

For example, compare:
- The workflow blob in the release commit.
- The workflow blob in the verifier commit recorded in the approval record.
Do not rely exclusively on the current verifier's HEAD, because the runbook intentionally permits a newer verifier to inspect an older release.

Also add a negative test that modifies or fabricates an approval record to claim a verifier that never checked the workflow.
4. Second finding: prerelease versions are not detected as newer
Medium - confirmed by source tracing
File: scripts/verify-published.ts

The relevant implementation is:
export function isNewer(version: string, than: string): boolean {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return false;
  const parts = (text: string): number[] => text.split('.').map(Number);
  const [a, b] = [parts(version), parts(than)];
  const index = a.findIndex((part, i) => part !== b[i]);
  return index !== -1 && (a[index] ?? 0) > (b[index] ?? 0);
}


The regular expression accepts only three numeric components.

Consequently, it ignores all prerelease versions.

For example:
Expected release: 0.1.0
Registry version: 0.1.1-beta.0


The latter is newer according to semantic version precedence, but isNewer() returns false.

publishedProblems() uses this function to determine whether a newer version exists.

A malicious or unexpected prerelease version can therefore escape that particular check.
Recommended correction
Use a proper SemVer implementation or implement the required semantic-version comparison correctly, including prerelease identifiers.

Add tests covering:
- 0.1.1-beta.0
- 0.1.1-rc.1
- 0.1.0-beta.1
- Numeric components exceeding JavaScript's safe integer range.
The last case matters because the current implementation also converts version components to JavaScript numbers.
5. Assessment of the requested security areas
These are preliminary source-inspection conclusions, not a complete audit.
Area	Assessment
Registry manifest comparison	Substantially improved
Workflow integrity check in staged verification	Correctly implemented
Workflow integrity after approval	Gap identified
Release artifact digest checking	Strong design
Shell injection through ordinary workflow inputs	No direct injection identified in inspected sections
Stage record construction	Malformed or incomplete output appears to fail closed
npm command arguments	Fixed commands and validated identifiers
Provenance statement binding	Substantial cryptographic binding observed
Certificate chain verification	Defensive implementation observed
DER parsing	Strict parsing observed
Transparency-log inclusion	Signed timestamp, checkpoint and Merkle proof are checked
TUF freshness	Previously documented rollback limitation remains
Partial approval logic	No confirmed false-pass identified in inspected implementation
Approval record authenticity	Important gap identified
Task 1: registry manifest and workflow
The new INSTALL_FIELDS list in package-manifest.ts includes:
const INSTALL_FIELDS = [
  'dependencies',
  'optionalDependencies',
  'peerDependencies',
  'peerDependenciesMeta',
  'dependenciesMeta',
  'acceptDependencies',
  'bundleDependencies',
  'bin',
  'directories',
  'engines',
  'os',
  'cpu',
  'libc',
  'scripts',
] as const;


This addresses the earlier omission of os, cpu and libc, along with several other fields.

The comparison also handles bundledDependencies, which is an alternative spelling.

I did not identify a confirmed semantic-equality bypass in the inspected comparator. However, I have not independently tested every npm, pnpm and Yarn manifest behavior, so I would not certify that the field list is exhaustive.

Regarding the new tests, the retrieved release verification tests demonstrate coverage of staging substitution, missing staging, incorrect digests and invalid provenance. I did not establish that every newly introduced manifest comparison has a corresponding negative test.
Task 2: release workflow
The workflow has several good security properties.

The publish job declares:
permissions:
  id-token: write


It does not receive repository write permissions.

The verify job builds the tarballs, records their digests and uploads the artifact. The publish job downloads that artifact and checks its contents against the verify job's digest output before staging.

This is important: an artifact replacement alone cannot silently change the staged package without also defeating the digest comparison.

The workflow also pins its actions to full commit SHAs.

However, id-token: write is a job-level permission. It is not restricted to the npm command. Any action or process executing in the publish job can potentially request the OIDC token.

That includes the pinned setup-node and download-artifact actions.

A compromised action or dependency executing during the build can also produce malicious tarballs and matching digests. Genuine provenance establishes the signing workflow identity; it does not establish that the build was clean.

The verifier cannot independently detect every compromise inside a trusted build job.
Task 3: cryptographic implementation
The retrieved implementation shows a deliberate chain of checks:
1. Transparency-log entry retrieval.
2. Signed entry timestamp verification.
3. Signed checkpoint verification.
4. Merkle inclusion verification.
5. Certificate-chain verification.
6. Certificate validity at the logged signing time.
7. Certificate transparency timestamp verification.
8. GitHub identity claims.
9. Reconstructed npm provenance statement.
10. Statement hash verification.
11. DSSE signature verification.
The implementation also compares the Sigstore bundle's repeated evidence with its log entry.

That is an important protection against mixing independently valid bundle components.

I did not establish a cryptographic bypass through the portions inspected. However, because I cannot certify complete inspection of verify.ts, I cannot provide the stronger conclusion that the entire cryptographic implementation is free of such a bypass.
6. File inspection coverage
The following table records what I can honestly certify about the retrieval.
File	Full source retrieved and inspected?	Main security responsibility
provenance/verify.ts	No - first portion not independently confirmed	Attestation and identity verification
provenance/log-entry.ts	Yes	Rekor signatures and inclusion proofs
provenance/certificate.ts	Yes	X.509 chain and certificate timestamps
provenance/der.ts	Yes	Strict DER parsing
provenance/error.ts	Yes	Fail-closed error handling
provenance/trusted-root.ts	Yes	Trusted keys and root freshness
provenance/tuf.ts	Yes	TUF metadata verification
verify-staged.ts	Yes	Pre-approval verification
verify-published.ts	Yes	Post-approval verification
verify-partial.ts	Yes	Mixed publication-state verification
pinned-verifier.ts	Yes, in separate ranges	Verifier pinning and evidence records
release-common.ts	Yes	GitHub, Git and release identity checks
package-manifest.ts	Yes, in separate ranges	Tarball and manifest verification
main-module.ts	Yes	Reliable script entry-point detection
.github/workflows/release.yml	Yes, in two ranges	Build, artifact transfer and staging
I have not independently completed inspection of every relevant test file.
7. Known limitations
These are separate from the newly identified findings.
1. TUF rollback protection: the verifier does not persist trusted metadata state between runs. An older, still-valid signed metadata chain can be accepted.
2. Build integrity: genuine provenance does not prove that the build environment or dependencies were uncompromised.
3. Unanswered npm approval requests: the scripts cannot determine whether a request with an unclear response will eventually take effect.
4. Manual authorization: the verifier does not itself authorize npm approvals.
5. External record integrity: approval records are not cryptographically authenticated.
The fifth point is particularly relevant to the workflow-integrity finding above.
8. Preliminary conclusion
Not suitable for pinning on the evidence currently available
The changes since the previous review materially improve the implementation.

In particular:
- The registry manifest comparison is substantially more complete.
- The staged verifier now checks the release workflow against the pinned verifier's workflow.
- The release workflow has a sensible separation between building/checking artifacts and staging them.
- The provenance implementation contains substantial cryptographic verification.
However, the workflow-integrity guarantee is not carried forward into the post-approval verification scripts, and the approval record does not authenticate that the earlier workflow check actually occurred.

The prerelease-version comparison also needs correction.

Required before recommending this commit as a pinned verifier:
1. Bind the post-approval checks to the workflow comparison performed by the original verifier.
2. Correct semantic-version comparison in isNewer().
3. Add regression tests for both issues.
4. Complete the remaining source and test inspection.
5. Execute the prescribed test suite against the exact commit.
I have not run npm staging, publishing, trust or approval commands, and have not initiated or approved any GitHub workflow.

Final assessment: preliminary rejection of this commit as a release-verifier pin. This is not a claim that the Sigstore cryptographic implementation has been broken; it is a finding about the integrity of the evidence connecting the verification stages.
~~~
