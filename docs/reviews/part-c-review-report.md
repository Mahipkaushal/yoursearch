YourSearch security review

Suitable after named changes
 Review completed · 1 January 2027
Overall conclusion: The commit-address check, archive-size validation and redirect restrictions are sound improvements. I found no confirmed path by which these changes allow an incorrect release to pass the cryptographic and artifact verification checks.

I did identify one confirmed resource-exhaustion weakness in the archive handling and one procedural concern concerning npm staging statuses. Neither demonstrates that an incorrect release can pass, but both deserve attention before treating this as the final pinned verifier.

This review is based on the supplied repository bundle, the changes, the source files and the relevant tests. I did not publish, stage, approve or modify anything in the repository.
1. Repository identity
I extracted repository.zip, cloned its Git bundle and checked the repository directly.
Verified repository identity

HEAD commit

5d5df0994a6a35699e9f056867c4f5b510a6ce64

scripts/ tree

c728f2fb86fa64e9f1bbe1516719ef2a62a8b463

Previous commit

cf8a2720bec5002f9fc9c1dae7e1d6363ca04277
Commit verification
Match

Tree verification
Match

Working tree
Clean


Both identifiers were obtained using Git, not taken on trust from the request.

The bundle contained the repository history and was sufficient for offline inspection.
2. Review environment and methodology
Item	Details
Company	OpenAI
Model	GPT-6
Review date	1 January 2027
Runtime	Node.js 22.16.0
Required runtime	Node.js 22.18 or later
Test runner	Not available
pnpm	Execution denied by environment permissions
What I actually did
1. Extracted and cloned the supplied Git bundle.
2. Verified HEAD and the scripts/ tree.
3. Examined the complete Git diff between the two specified commits.
4. Examined the changed implementations and their relevant callers.
5. Examined the added and modified test cases.
6. Ran independent Node.js experiments against readTarball().
7. Ran an independent experiment against assertReviewedWorkflow().
8. Traced the error-handling paths for failed HTTP requests.
9. Compared the changed runbook instructions against the actual implementation.
Tests: I could not execute the Vitest suite because pnpm was unavailable. I therefore do not claim that the repository's test suite passed.

I did execute independent experiments using Node.js 22.16.0 with experimental TypeScript stripping. These are reported separately below.
3. Attachment completeness
I checked the actual uploaded files and confirmed their terminating lines.
Attachment	Ending confirmed	Inspection
1-changes.txt	END OF ATTACHMENT 1-changes.txt	Changed hunks examined against Git diff
2-scripts.txt	END OF ATTACHMENT 2-scripts.txt	Relevant implementations and callers examined
3-tests.txt	END OF ATTACHMENT 3-tests.txt	Changed test cases and surrounding assertions examined
repository.zip	Not applicable	Bundle extracted and Git repository inspected
The three text attachments were complete. Their displayed contents were not treated as complete source listings where the interface truncated them.

I examined the actual repository versions of the seven changed scripts. I did not independently inspect every unchanged line of all seven scripts or execute every test file.
4. Answers to questions a–h
a. Can any input now pass a check that it did not pass before?
No new acceptance path was identified.

The changes are either stricter or informational:
Change	Effect
Commit assertion	Rejects trees and tags that could previously pass
Tarball size validation	Rejects oversized or structurally incomplete entries
Redirect restrictions	Rejects redirected HTTP requests
npm status	Adds information without weakening existing checks
Tests	Adds regression coverage
The important distinction is that the npm status change does not make the actual artifact checks weaker.

There is no new condition under which an incorrect tarball, incorrect digest or invalid provenance becomes acceptable.

I found no newly introduced bypass.
b. Can git cat-file -t return an empty, ambiguous or misleading result?
No, not in the examined implementation under the stated threat model.

Relevant code:

pinned-verifier.ts:78–89
export function assertReviewedWorkflow(release: string, verifier: string): void {
  const type = git('cat-file', '-t', verifier);
  if (type !== 'commit') throw new Error(`the verifier ${verifier} is a ${type}, not a commit`);


The implementation has several useful properties:
- commitId() requires exactly 40 lowercase hexadecimal characters.
- The command uses execFileSync, not a shell command.
- An unknown object causes Git to fail, and the exception propagates.
- A successful cat-file -t returns the object's actual type.
- .trim() does not turn a valid object type into an empty result.
A full object ID does not have the short-object-name ambiguity associated with abbreviated Git revisions.
Independent experiment
I supplied the actual tree ID of HEAD as the verifier identifier.

Result:
the verifier a43a955d9e5dc564ff66389706c3c74b5fb32b72 is a tree, not a commit


I also supplied an all-zero, nonexistent object ID.

Result:
git cat-file: could not get object info


The command failed rather than returning an empty type that could pass.

Conclusion: The assertion is effective.

The known limitation remains: another commit containing the identical release.yml can pass. That is explicitly acknowledged in the source comments and is not a new finding.
c. Can a damaged or hostile archive still cause problems?
This is the area where I found an additional weakness.
What the change fixes correctly
Relevant code:

package-manifest.ts:102–129
const MAX_UNPACKED = 64 * 1024 * 1024;

export function readTarball(gzipped: Uint8Array): Map<string, Buffer> {
  const data = gunzipSync(gzipped, { maxOutputLength: MAX_UNPACKED });


The size parser is also substantially better:
const digits = /^ *([0-7]+) *$/.exec(text(offset + 124, 12))?.[1];
if (digits === undefined) throw new Error('the tarball has an entry without a valid size');
const size = Number.parseInt(digits, 8);


And:
offset += 512 + Math.ceil(size / 512) * 512;
if (offset > data.length) throw new Error('the tarball ends within an entry');


This addresses the previous possibility of an invalid size causing the parser to revisit the same entry indefinitely.

The new implementation also prevents a gzip decompression bomb from producing an arbitrarily large decompressed buffer.
Independent experiment: decompression bomb
I created a gzip archive containing 65 MiB of zeros.

The compressed input was below 100 KB.

Result:
ERR_BUFFER_TOO_LARGE
Cannot create a Buffer larger than 67108864 bytes


Confirmed protection
The output limit works.
Finding: compressed input is not bounded
Medium · Confirmed
The 64 MiB restriction only limits decompressed output.

It does not limit the compressed input supplied to readTarball().

This matters because the caller first reads the complete downloaded file into memory.

Relevant code:

pinned-verifier.ts:154–159
download(stageId) {
  return npm(`stage download ${stageId}`, (_, directory) => {
    const [file, ...others] = readdirSync(directory);
    if (file === undefined || others.length > 0) throw new Error('npm downloaded no tarball');
    return readFileSync(join(directory, file));
  });
},


A hostile registry can supply an unusually large compressed file whose decompressed output remains small.

For example, gzip supports concatenated members. An archive containing many empty gzip members can have a large compressed representation while producing almost no decompressed data.

I tested this with:
- 2,000,000 concatenated empty gzip members.
- Approximately 38.15 MiB of compressed input.
- Zero decompressed bytes.
Result:
result 0 inputMiB 38.14697265625


readTarball() accepted it.

This is a confirmed demonstration that the 64 MiB limit does not bound the memory consumed by the compressed input.

A substantially larger input can consume correspondingly more memory before the decompressed-output limit becomes relevant.

Security impact:
- A hostile npm response can cause excessive memory consumption.
- Verification can terminate due to resource exhaustion.
- It does not establish a route for an incorrect release to pass.
Recommended correction:

Introduce a compressed-file size limit before readFileSync() reads the complete file.

For example, use statSync() to check the downloaded file size and reject it before loading it into memory.

The compressed limit should be based on the actual expected package sizes, with reasonable headroom.

The decompressed limit should remain independently enforced.
Duplicate entries
The implementation uses:
entries.set(path.replace(/^package\//, ''), Buffer.from(body));


Therefore, two regular entries with the same resulting path overwrite each other in the Map.

The last entry wins.

This is not new behaviour.

The parser does not independently reject duplicate names.

For its current callers, this is not automatically a bypass: the downloaded tarball is also compared byte-for-byte against the recorded digest.

Nevertheless, duplicate-entry handling should not be confused with a complete validation of tar archive structure.
Other entry types
The parser only adds regular files:
if (type === '0' || type === '' || type === '\0') {
  entries.set(path.replace(/^package\//, ''), Buffer.from(body));
}


Other entry types, including symbolic links and hard links, are not represented as files in the resulting Map.

PAX extended headers are processed separately.

This behaviour predates the current change.

The manifest validation checks the resulting file map, including whether exported and executable targets exist.

I did not identify a new bypass caused by this behaviour.
Data after the archive end
The parser stops when it encounters an all-zero 512-byte block:
if (data.subarray(offset, offset + 512).every((byte) => byte === 0)) break;


It does not inspect the remainder of the decompressed archive after that point.

I constructed an archive containing:
1. A valid package.json.
2. Two zero-filled termination blocks.
3. Additional nonzero bytes.
The parser returned the manifest and ignored the trailing bytes.

This is existing behaviour.

The caller's digest comparison is important here: the complete compressed tarball, rather than just the parsed files, is compared against the expected integrity.

I did not establish that npm would extract or execute content after the tar termination marker. Therefore, I am not treating this as a confirmed release bypass.
d. Can the stricter parser reject a genuine npm or pnpm tarball?
Yes, in principle.

The 64 MiB decompressed limit is a hard limit.

A genuine npm/pnpm tarball exceeding that size will be rejected, regardless of whether its contents are legitimate.

Other potential compatibility restrictions include:
- Non-octal or unusual numeric size encodings.
- An entry whose declared size or padding extends beyond the decompressed archive.
- Archive formats outside the parser's supported ustar/PAX subset.
However, the project packages are described in the source as substantially smaller than the limit.

I did not execute pnpm pack, build the seven packages or compare their real packed sizes because the required pnpm installation was unavailable.

Therefore:
- I found no evidence that a currently expected YourSearch package will be rejected.
- I cannot certify compatibility against an actual npm/pnpm-produced release tarball.
- The 64 MiB restriction is reasonable as a defensive limit, provided the actual package sizes are verified.
Recommendation: Include a real pack-and-parse compatibility test in the release verification process.
e. Are there requests that still follow redirects?
I examined the direct fetch calls across the release scripts.

The four relevant request paths are:
Request	Implementation	Redirect policy
npm registry	verify-published.ts	error
GitHub API	release-common.ts	error
Sigstore transparency log	provenance/log-entry.ts	error
Sigstore TUF repository	provenance/tuf.ts	error
The verify-partial.ts flow uses the shared get() implementation.

I found no remaining direct fetch request in the seven release scripts that intentionally follows redirects.
Does a refused redirect cause failure?
Yes.

The get() implementation:

verify-published.ts:51–55
export async function get(url: string, fetcher: typeof fetch): Promise<Response> {
  const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
  return response;
}


A redirect refusal produces a rejected fetch operation.

The error is propagated or collected as a verification problem by the relevant caller.

For staged verification, the error becomes a package problem and contributes to the blocked result.

For published verification, the error contributes to failed verification.

The entry-point tests also contain a fetch stub that refuses requests without the required redirect option.
Independent integration test
The added test in release-verification.test.ts creates two local HTTP servers.

One responds normally.

The other responds with HTTP 302 and points to the first server.

The test verifies that:
- A direct request succeeds.
- A redirected request fails.
- The destination server is never contacted.
The test itself was not executed as part of Vitest, but its implementation is consistent with the production get() behaviour.

Conclusion: The redirect change is correct.

One important qualification remains: npm's own CLI is outside this protection. The known limitation concerning npm stage list and npm stage download remains valid.
f. Can npm status mislead the maintainer?
There are two separate issues.
Terminal control characters
The implementation uses:

verify-staged.ts:186
console.log(`  on npm     ${npmStatus === null ? 'no status' : JSON.stringify(npmStatus)}`);


This is a good choice.

JSON.stringify() escapes ordinary control characters such as:
- Newlines.
- Carriage returns.
- Tabs.
- ANSI escape characters.
The test also includes a newline-containing status:
'a\nb'


Expected output:
  on npm     "a\nb"


This prevents a straightforward newline-based output injection.
Finding: Unicode bidirectional formatting characters
Low · Confirmed by code inspection
JSON.stringify() does not escape all Unicode formatting characters.

For example, a status containing U+202E (RIGHT-TO-LEFT OVERRIDE) can retain that character in the printed output.

Depending on terminal rendering, it can visually reorder portions of the status line.

This is not the same as ANSI terminal command injection, but it can make displayed information confusing.

Recommended correction: Escape Unicode bidirectional control characters before printing npm-provided status values.

This is a presentation-hardening improvement, not an artifact verification bypass.
Should unknown statuses block?
This requires a distinction between the script and the runbook.

The script intentionally does not interpret status:

verify-staged.ts:103–110
const items = staged.list(name);
const listed = Array.isArray(items) ? (items as Array<Record<string, unknown>>) : [];
if (listed.length !== 1) {
  problems.push(`npm lists ${String(listed.length)} stagings, expected exactly one`);
}
const [item] = listed;
if (typeof item?.status === 'string') npmStatus = item.status;


There is no status-based rejection.

The test explicitly demonstrates that statuses including validating, approved and an arbitrary newline-containing string do not independently prevent success.

This is intentional behaviour.

However, the runbook says:

RELEASING.md:419
Do not go on to an approval while any package says validating. Wait, and run the check again.

The problem is that the same runbook acknowledges that npm does not document status values.

Consequently, there is no established basis for concluding that every status other than validating is safe.

For example, consider an npm response containing:
{
  "status": "failed"
}


If all other checks pass, the script still reports success.

I cannot establish what npm actually means by that status because the project explicitly acknowledges that these values have not been observed or documented.

My recommendation: Keep the script's status informational, but make the runbook explicitly require investigation and resolution of any previously unobserved status before approval.

This is preferable to silently treating an unknown value as safe.
g. Does RELEASING.md accurately describe the scripts?
Mostly yes.

The changes improve several important distinctions.
What is accurately described
- The script checks that exactly one staging is listed.
- The recorded staging identity is checked.
- Tarball bytes are checked.
- Provenance is checked.
- npm's status is displayed but not interpreted.
- The approval record does not authorize publication.
- The maintainer must separately approve the package.
- The status of an approval request without a clear answer remains unknown.
The updated wording at RELEASING.md:410–417 accurately describes the principal checks.

The distinction between verification and authorization is especially important.
Procedural concern
The status instruction at line 419 needs the clarification discussed in section f.

Otherwise, a maintainer might interpret the instruction as meaning that any status other than validating is acceptable.

That interpretation is not supported by the available evidence.
Could the runbook lead to approving something not verified?
There is no evidence that following the runbook bypasses the tarball digest, provenance or release identity checks.

However, it can leave an unrecognized npm staging state unresolved.

The distinction matters:
- The artifact may be verified.
- The npm staging state may not be understood.
- Those are not equivalent guarantees.
The runbook should make this distinction explicit.

I found no other newly introduced instruction that authorizes bypassing the seven-package verification.
h. Would tests catch removal of each change?
Change	Relevant test coverage	Assessment
Commit assertion	release-entry-points.test.ts	Good
Tarball output limit	check-packages.test.ts	Good
Invalid tar sizes	check-packages.test.ts	Good
Truncated archive entries	check-packages.test.ts	Good
Redirect restrictions	release-entry-points.test.ts, release-verification.test.ts	Good
npm status printing	release-verification.test.ts, release-entry-points.test.ts	Good
Missing provenance components	provenance.test.ts	Good
Specific observations
Commit assertion

The added tests cover a bare tree and a tag object. Removing the commit assertion would cause those cases to pass the old workflow comparison, contrary to the expected rejection.

Tarball validation

The tests cover:
- Previously problematic size encodings.
- Invalid size strings.
- Truncated entry data.
- Oversized declared entries.
- A 65 MiB decompression bomb.
These tests would detect removal of the new protections.

Redirects

The entry-point fetch stub requires redirect: 'error'.

Removing that option from a covered request causes the test stub to reject the request.

The actual local-server integration test also checks that a redirect is refused.

Status

The new test verifies that npm status is displayed and does not enter the approval record.

The newline case is useful.

However, the tests do not cover Unicode bidirectional formatting characters.

Provenance

The additional tests cover missing signatures, payloads and transparency-log fields.

They are meaningful regression tests, not obviously vacuous assertions.
Test coverage gaps
I would add:
1. A test for a large compressed input with very little decompressed output.
2. A test for the maximum compressed-file size.
3. A test for Unicode bidirectional characters in npm status.
4. A test documenting the intended behaviour for unrecognized npm statuses.
5. A test using an actual npm/pnpm-produced tarball.
I found no newly added test that is obviously incapable of failing.
5. Findings
The following table separates actual security impact from procedural and presentation concerns.
F-01: Compressed tarball input is unbounded
Medium

Classification: Confirmed.

Affected files:
- scripts/package-manifest.ts:102–110
- scripts/pinned-verifier.ts:154–159
Evidence:

The decompressed-output limit does not limit compressed input. The caller reads the complete downloaded file into memory before parsing.

I confirmed that approximately 38.15 MiB of concatenated empty gzip members is accepted while producing zero decompressed bytes.

Attacker input: A sufficiently large compressed archive containing many empty gzip members.

Can it let a wrong release pass? No.

Impact: Resource exhaustion during staged verification, potentially preventing the maintainer from completing verification.

Required correction: Enforce a compressed-file size limit before reading the downloaded file into memory.
F-02: Unrecognized npm statuses are not a stop condition
Medium

Classification: Suspected procedural weakness.

Affected files:
- scripts/verify-staged.ts:103–110
- RELEASING.md:417–419
- scripts/test/release-entry-points.test.ts:592–610
Evidence:

An arbitrary string status does not generate a verification problem. The runbook explicitly identifies validating as a stop condition but does not establish safe meanings for other values.

Attacker input: An npm response containing an unrecognized status such as failed.

Can it let a wrong release pass? No demonstrated artifact or provenance bypass.

Impact: A maintainer could proceed with an npm staging state whose meaning has not been established.

Required correction: Clarify that unrecognized statuses require investigation before approval.
F-03: Unicode bidirectional controls in npm status
Low

Classification: Confirmed by code inspection.

Affected file: scripts/verify-staged.ts:186

Evidence:

JSON.stringify() escapes ordinary control characters but does not escape every Unicode bidirectional formatting character.

Attacker input: An npm-provided status containing U+202E.

Can it let a wrong release pass? No.

Impact: Potentially misleading terminal presentation.

Recommended correction: Escape Unicode directional formatting controls before printing.

No Critical finding was established.

No confirmed High-severity release-verification bypass was established.
6. Remaining known points
I checked the supplied known-points list against the change.
Known point	Review assessment
Older valid Sigstore metadata	No new issue identified
Any commit with identical workflow	Still applies; accurately documented
Approval record is unauthenticated	Still applies; accurately documented
npm CLI redirects	Still outside the fetch restrictions
Actual npm staging behaviour unobserved	Remains an important operational limitation
Certificate fields .22 and .24	Not changed by this commit
I did not independently re-review the full certificate-field rationale in M5_S3_AI_REVIEW_3.md. Therefore, I cannot certify that its arguments are correct.

The new commit assertion does not resolve the previously acknowledged workflow-identity limitation.
7. Final assessment
Suitable after named changes
The changes are directionally correct, and the principal security improvements work as intended.

My assessment by change:
Change	Assessment
Require verifier object to be a commit	Accept
Validate tar entry sizes and decompression output	Accept with input-size fix
Refuse HTTP redirects	Accept
Display npm status without interpreting it	Accept with runbook clarification
Additional tests	Accept
Runbook changes	Clarify status handling
Changes I recommend before pinning
1. Bound compressed archive size. Check the downloaded file size before readFileSync().
2. Clarify unknown npm statuses. Require investigation before approval when a status has not been established as acceptable.
3. Harden status output. Escape Unicode bidirectional formatting characters.
The first two are the substantive recommendations. The third is a minor presentation improvement.
What I would not change
I would retain:
- The full object-ID requirement.
- The git cat-file -t assertion.
- The 64 MiB decompression limit.
- Strict redirect handling.
- The separation between npm status reporting and cryptographic verification.
- The additional regression tests.
Release decision
I would not describe this commit as having a demonstrated release bypass.

However, I would address the compressed-input resource-exhaustion issue and clarify the npm status procedure before making it the final pinned verifier.

Final conclusion: Suitable after the two substantive changes above.

No npm staging, approval, publication, workflow execution or repository modification was performed during this review.
