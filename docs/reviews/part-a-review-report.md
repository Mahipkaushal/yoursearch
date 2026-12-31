Security review: scripts/provenance/verify.ts
No Critical findings
No High findings
1 Medium finding
1 Low finding

Overall assessment: The verification design is sound. The transparency-log verification, certificate validation, release identity comparisons, statement reconstruction and signature verification form a coherent chain of cryptographic checks.

However, I found one identity-policy gap that should be addressed before selecting this commit as the pinned verifier. I also confirmed that some malformed JSON types are accepted when they represent the same underlying cryptographic bytes.

The important distinction: I did not find an input that makes the verifier accept a different workflow, tag, commit or run under the stated threat model.
1. Review identification and integrity
Repository identity
Commit
Verified

cf8a2720bec5002f9fc9c1dae7e1d6363ca04277
scripts/provenance tree
Verified

bc5d678fc0d47ef65a3449ba500696820dcefd68

Additional verification
- Extracted the nested repository.zip from the uploaded archive.
- Cloned the Git bundle without accessing the network.
- Executed git rev-parse HEAD.
- Executed git rev-parse HEAD:scripts/provenance.
- Compared the actual Git blob of verify.ts with the attachment's recorded blob.
- Both matched.

These identifiers were independently checked, not simply copied from your request.
Reviewer and environment
Item	Details
Company	OpenAI
Model	GPT-6
Review date	31 December 2026
Operating environment	Container, Linux
Node.js	v22.16.0
Repository	Local Git bundle
Network-dependent tests	Not run
Custom experiments	Run successfully
Important execution limitation: The available Node.js version is 22.16.0, whereas your instructions specify 22.18 or later. I used Node's experimental TypeScript stripping to execute the provenance modules. I did not install dependencies or run Vitest.
2. Attachment completeness
All requested source files available in full
I checked the terminal markers and the final source-file markers in every attachment.
Attachment	Files	Read through
A1	verify.ts	Line 291/291
A2	log-entry.ts	Line 241/241
A2	certificate.ts	Line 302/302
A2	der.ts	Line 123/123
A2	error.ts	Line 35/35
A2	trusted-root.ts	Line 137/137
A3	release-common.ts	Line 260/260
A3	verify-staged.ts	Line 213/213
A3	verify-published.ts	Line 182/182
A4	provenance.test.ts	Line 825/825
A4	helpers/sigstore.ts	Line 489/489
All four attachment-ending markers were visible.

There were no partially read files in this review.
3. Task 1 — Complete check inventory
This table follows the execution order in scripts/provenance/verify.ts.

The distinction between the evidence and the expected values is important:
- Evidence: Information supplied by the transparency log, certificate or Sigstore bundle.
- Trust: Locally trusted Sigstore root, certificate authorities and transparency-log keys.
- Expected: Values supplied by the release-verification caller.
- Subject: Package identity and SHA-512 digest supplied by the caller, which must originate from the actual tarball.
3.1 Subject digest and transparency log
Line	Check	Compared values and their origins	What omission would permit
221	SHA-512 format	subject.sha512 must be exactly 128 lowercase hexadecimal characters. Subject input.	Malformed or ambiguous digest input could enter subsequent verification.
222	Transparency-log verification	Entry's log ID against trusted log IDs; integrated time against trusted key validity; signed entry timestamp against the log's public key; checkpoint signature against the trusted log; inclusion proof against checkpoint root.	An attacker could supply an entry that was not recorded by a trusted transparency log.
223	Logged entry parsing	JSON body must be a valid npm DSSE entry. Evidence.	Other entry types could be interpreted as npm provenance.
The check at line 222 delegates to verifyLogEntry() in log-entry.ts.

That function performs several independent cryptographic checks:
1. Selects a trusted log using its log ID and validity period.
2. Verifies the signed entry timestamp (SET).
3. Verifies the signed checkpoint.
4. Compares checkpoint tree size and root hash with the inclusion proof.
5. Reconstructs the Merkle root from the logged body.
6. Requires that reconstructed root to match the signed checkpoint.
These are not merely structural checks. They establish that the exact logged body was included in a tree committed to by a trusted log.

The distinction between logIndex and the inclusion-proof index is also correctly maintained.
3.2 Logged attestation structure
These checks are performed inside loggedAttestation().
Line	Check	Compared values and their origins	What omission would permit
196	Entry kind	kind must equal dsse. Evidence.	Another Rekor entry type could be interpreted as DSSE.
197	API version	apiVersion must equal 0.0.1. Evidence.	An unsupported entry representation could be accepted.
198	Hash algorithm	payloadHash.algorithm must equal sha256. Evidence.	A different hash interpretation could be used.
199	Hash presence	payloadHash.value must not be undefined. Evidence.	Missing hash information could reach later processing.
200	Signature count	Exactly one signature must exist. Evidence.	Ambiguous signature selection could occur.
201	Signature presence	First signature must contain signature. Evidence.	Missing signature data could reach cryptographic verification.
202	Verifier presence	First signature must contain verifier. Evidence.	Missing certificate information could reach parsing.
210	Certificate parsing	Verifier's base64-decoded PEM must contain exactly one parseable certificate. Evidence.	An ambiguous or malformed signing certificate could be accepted.
The certificate is extracted from the logged entry itself.

That is important because the verifier does not simply trust the certificate supplied separately in the npm bundle.
3.3 Certificate verification
Line	Check	Compared values and their origins	What omission would permit
226	Certificate chain	Leaf and authority signatures, issuer/subject relationships, key identifiers, certificate validity periods and CA constraints against locally trusted authorities.	An untrusted or improperly issued signing certificate could be accepted.
227	Certificate transparency	SCT signature, log ID and timestamp against trusted certificate-transparency log keys and their validity periods.	A certificate not properly logged by a trusted CT log could be accepted.
More specifically, verifyCertificateChain() checks:
- Certificate validity at the transparency-log integrated time.
- The issuing authority's validity at that time.
- The complete chain to a trusted root.
- Issuer/subject relationships.
- Certificate signatures.
- Authority key identifiers where available.
- Basic constraints.
- CA key usage.
- Path-length constraints.
- Unknown critical extensions.
It also checks that the leaf certificate is suitable for code signing.

The certificate's current validity is not compared against today's date. That is correct: the relevant time is the independently verified logged signing time.
3.4 Identity verification — every individual claim
This is the most important part of the review.

verifyIdentity() uses the same() helper to perform exact string comparisons.

The certificate provides the actual values. The caller provides the expected values.
Line	Identity claim	Actual value	Expected value	What omission would permit
94	Issuer	Fulcio OID .8	GitHub Actions issuer URL	A certificate from another OIDC issuer could pass this claim.
95	Repository	OID .12	Expected GitHub repository URL	A different source repository could pass this claim.
96	Repository ID	OID .15	Expected numeric repository ID	Repository-name reuse could become harder to detect.
97	Owner	OID .16	Expected repository owner URL	A different repository owner could pass this claim.
98	Owner ID	OID .17	Expected numeric owner ID	Owner-name reuse could become harder to detect.
99	Ref	OID .14	Expected release tag	A branch or different tag could pass this claim.
100	Commit	OID .13	Expected release commit	A different source commit could pass this claim.
101	Workflow identity	Certificate SAN URI	Expected workflow URI including ref	A certificate for another workflow identity could pass.
102	Signing workflow	OID .9	Expected workflow URI including ref	A different signing workflow could pass this claim.
103	Signing workflow commit	OID .10	Expected release commit	A different signing-workflow revision could pass.
104	Top-level workflow	OID .18	Expected workflow URI including ref	A different initiating workflow could pass.
105	Top-level workflow commit	OID .19	Expected release commit	A different initiating workflow revision could pass.
106	Event	OID .20	Expected workflow_dispatch	Another triggering event could pass this claim.
107	Runner	OID .11	github-hosted	A self-hosted runner could pass this claim.
109	Environment	OID .23	Expected npm-publish	A different job/environment could pass this claim.
All comparisons are exact string comparisons.

There is no case-insensitive comparison or substring matching for these identity values.
Run and attempt verification
Line	Check	Compared values and their origins	What omission would permit
111	Run claim presence	OID .21 must exist. Evidence.	Missing run identity could be accepted.
112	Run URL prefix	Certificate run URL against expected repository and run ID.	Another run could pass this check.
113	Attempt extraction	Extracted suffix after the expected run URL prefix.	A different URL structure could be misinterpreted.
115	Attempt syntax	Attempt must match ^[1-9]\d*$.	Empty, zero or malformed attempt identifiers could pass.
116	Expected attempt	Actual attempt against expected attempt, when supplied.	Another attempt of the same run could pass.
The implementation is:
const run = claim(21, 'run');
const prefix = `${repository}/actions/runs/${String(expected.runId)}/attempts/`;
const attempt = run.startsWith(prefix) ? run.slice(prefix.length) : '';

if (
  !/^[1-9]\d*$/.test(attempt) ||
  (expected.runAttempt !== undefined && attempt !== String(expected.runAttempt))
) {
  throw new ProvenanceError(...);
}


This is correctly implemented.

The attempt must be a positive decimal integer, and the entire remaining suffix must match.

There is no acceptance of:
- A different run ID.
- A different repository.
- An empty attempt.
- A zero attempt.
- A malformed attempt.
- An additional URL path after the attempt.
One nuance: ExpectedRelease.runAttempt is optional. If omitted, any positive attempt of the exact expected run is accepted.

That is explicitly documented and tested. The production callers do not omit it.
3.5 Reconstructed statement and signature
Line	Check	Compared values and their origins	What omission would permit
232	Statement hash	SHA-256 of rebuilt statement against the logged payloadHash.value. Expected release, subject and verified certificate run versus logged hash.	An attestation for another package, version, digest or release could pass.
239	DSSE signature	Signature over DSSE PAE bytes against the certificate public key. Evidence and certificate.	A logged hash without a valid signature from the certificate's private key could pass.
241	Signature result	Boolean result must be true.	Invalid signatures could be accepted.
This is a particularly strong part of the design.

The verifier does not trust a statement merely because it appears in a bundle.

It reconstructs the statement using the expected values and then checks both its hash and its signature.
3.6 Bundle verification
These checks apply to bundleLogEntry().
Line	Check	Compared values and their origins	What omission would permit
272	Entry count	Exactly one transparency-log entry. Bundle.	Ambiguous log evidence could be selected.
272	Signature count	Exactly one DSSE signature. Bundle.	Ambiguous signatures could be selected.
272	Payload presence	DSSE payload must exist. Bundle.	Missing statement data could be accepted by the bundle parser.
275	Entry parsing	Bundle's tlog entry must be structurally parseable. Evidence.	Malformed log evidence could enter verification.
276	Logged attestation parsing	Extracts the authoritative hash, signature and certificate from the bundle's logged body. Evidence.	The bundle could be interpreted without validating its logged attestation.
280	Payload type	Bundle payload type against expected in-toto DSSE type.	A different payload type could be accepted.
281	Payload hash	SHA-256 of bundle payload against logged payload hash.	The bundle could contain a different statement.
282	Signature binding	Bundle signature bytes against logged signature bytes.	The bundle could contain a different signature.
283	Certificate binding	Bundle raw certificate bytes against logged certificate bytes.	The bundle could contain a different certificate.
Task 1 conclusion: All major cryptographic boundaries are present. The identity comparison has one completeness issue, discussed below.
4. Task 2 — Security questions
a. Can verifyProvenance() return for a tarball that the expected workflow, tag, commit and run did not sign?
No, assuming the cryptographic primitives and trusted signing keys remain secure and the caller supplies the correct expected values and tarball digest.

The required conditions are cumulative:
1. A trusted transparency log must authenticate the entry.
2. The entry must be included in a tree authenticated by that log.
3. The logged entry must contain the DSSE signature and certificate.
4. The certificate must chain to a trusted Fulcio authority.
5. The certificate must be valid at the authenticated logging time.
6. The certificate must satisfy the code-signing usage requirements.
7. The certificate's release identity claims must match the expected values.
8. The rebuilt statement must hash to the logged payload hash.
9. The signature must verify using the public key in that certificate.
An attacker cannot simply substitute:
- A different repository.
- A different repository ID.
- A different tag.
- A different commit.
- A different workflow.
- A different run.
- A different attempt, when the expected attempt is supplied.
- A different package digest.
There are two qualifications.

First: verifyProvenance() receives a digest, not the tarball bytes. It verifies the digest supplied in subject. Its callers must correctly calculate that digest from the actual tarball. Both staged and published callers do this.

Second: If the caller deliberately omits runAttempt, the verifier accepts another positive attempt of the same run. The production callers supply the attempt, so this is not a production bypass.

I found no way to make a different workflow, tag, commit or run pass through the current cryptographic checks.
b. Are the log entry, certificate, signature and statement bound to one another?
Yes. The binding is correctly implemented.

There are three important relationships.
1. Transparency-log binding
Signed transparency-log entry
- Attestation hash
- Signature
- Certificate

Authenticated by SET, checkpoint and Merkle inclusion proof

2. Statement binding
Rebuilt npm statement
SHA-256 comparison with logged payload hash
3. Signature binding
DSSE signature over rebuilt statement
Verification using the logged certificate's public key

The bundle adds another binding layer:
- Bundle payload must hash to the logged payload hash.
- Bundle signature must equal the logged signature.
- Bundle certificate must equal the logged certificate.
Can parts of different log entries be combined?
I tested this.

I generated two separate valid attestations for the same subject and expected release.
Experiment	Result
Replace payload with payload from the other attestation	Accepted
Replace signature with signature from the other attestation	Rejected
Replace certificate with certificate from the other attestation	Rejected
Replace logged entry body with the other entry body	Rejected
The payload experiment is worth explaining.

Both attestations had exactly the same package, version, digest and expected release. Therefore, their rebuilt statement bytes were identical.

Swapping those identical statement bytes is harmless. The payload hash remains correct, and the original certificate and signature remain valid.

This is not a way to combine different provenance claims.

A different statement would require a matching logged hash and a valid signature.

Conclusion: No meaningful cross-entry combination bypass was found.
c. Is rebuilding the statement instead of parsing the logged statement safe?
Yes. This is a good security decision.

The code at lines 126–165 constructs the npm provenance statement.

It includes:
Statement component	Source
in-toto statement type	Constant
Package name	Expected subject
Package version	Expected subject
SHA-512 digest	Expected subject
Predicate type	Constant
Build type	Constant
Workflow ref	Expected release
Repository	Expected release
Workflow path	Expected release
GitHub event	Expected release
Repository ID	Expected release
Owner ID	Expected release
Resolved Git commit	Expected release
Builder ID	Constant
Invocation ID	Verified certificate run
This prevents an attacker from choosing arbitrary statement fields and having the verifier interpret them as trusted release metadata.

The comparison at line 232 establishes that the reconstructed statement is the one whose hash was logged.

The signature check then establishes that the certificate's private key signed that exact statement.
Does the reconstructed statement leave anything important out?
I found no missing field that permits a different release identity to pass.

There are fields that are not included in the SLSA statement itself:
- Deployment environment.
- Runner environment.
- Raw OIDC token subject.
- Repository visibility.
However, some are independently checked in the certificate, and others are optional metadata.

The important distinction is that the certificate identity and the SLSA statement are two separate verification layers.

The environment and runner are checked independently rather than being trusted merely because the statement omits them.

There is one certificate-identity completeness issue involving the raw token subject, addressed in section 5.
d. Is an identity claim missing or incorrectly checked? Is run/attempt verification correct?
The existing comparisons are correct, but the implementation does not check every modern Fulcio identity extension.

I found two omitted extensions:
OID	Meaning	Current implementation
.22	Source repository visibility at signing	Not checked
.24	Original OIDC token subject	Not checked
The official Sigstore Fulcio OID documentation identifies these extensions and their meanings. 

GitHub

The .24 extension is particularly relevant because it preserves the original OIDC sub claim.

The other identity checks do not directly compare that original claim.
Experimental confirmation
I used the test Sigstore helper to produce correctly signed synthetic evidence.

I changed only these certificate claims:
OID .22 = private

OID .24 = repo:someone/else:ref:refs/heads/main


All other identity claims remained correct.
OID .22 mismatch
Accepted

OID .24 mismatch
Accepted

Both experiments passed through verifyProvenance() using valid synthetic signatures and the test trust root.

This confirms that these extensions are not currently part of the identity policy.

Importantly, this does not establish that an attacker can make a different repository, commit, workflow or run pass. Those claims are independently checked.

My recommendation:
- Add explicit handling for OID .24.
- Define the expected token subject for the YourSearch publishing workflow.
- Decide whether repository visibility .22 should be pinned to public.
- Add negative tests for mismatched and missing claims.
The .22 extension is optional metadata in Fulcio's documentation, so its absence should be handled according to an explicit policy rather than blindly requiring it.
Run and attempt
The run/attempt implementation itself is correct.

I also checked the callers.

StageRecord requires both runId and runAttempt. The parser requires positive safe integers:

pinned-verifier.ts:191–198

Consequently, production callers do not rely on the optional-attempt behaviour.
e. Can bundleLogEntry() return something different from its log entry?
Not in a way that breaks the cryptographic binding.

At lines 279–283, it checks:
1. Payload type.
2. Payload hash.
3. Signature bytes.
4. Certificate bytes.
The actual logged entry is parsed at line 275, and the logged attestation is extracted at line 276.

There is no independent trust in the bundle's certificate or signature.
Does the caller verify the returned entry?
Yes.

In scripts/verify-published.ts:
117  const entry = bundleLogEntry(provenance[0]?.bundle);
118  verifyProvenance(entry, { name, version, sha512: sha512Hex(integrity) }, expected, trust);
119  if (logIndex !== undefined && entry.logIndex !== logIndex) {


This is correct.

The returned entry undergoes complete provenance verification, followed by a comparison against the previously recorded log index.

The staged caller uses fetchLogEntry() directly instead.

I found no caller that treats the result of bundleLogEntry() as independently verified.
f. Is the certificate checked for the correct time, roots and use?
Yes.

The certificate is checked at the transparency log's authenticated integrated time.

This is the correct time reference.

The certificate may have expired by the time the maintainer performs verification, and that should not invalidate a legitimate historical signature.

The code also checks:
- Trusted Fulcio authority chain.
- Authority validity at signing time.
- Certificate validity at signing time.
- Certificate signatures.
- Basic constraints.
- CA key usage.
- Path-length restrictions.
- Key identifiers when available.
- Unknown critical extensions.
- Duplicate certificate extensions.
- Certificate transparency timestamps.
- CT log validity at the SCT timestamp.
- CT signatures.
- Leaf code-signing EKU.
- Leaf digital-signature key usage.
One implementation detail deserves clarification.

The code checks the trusted log key's validity at the log's integrated time, and the CT log key's validity at the certificate timestamp.

Those are two different timestamps, appropriately used for two different purposes.

I found no certificate-time bypass.
g. Does every missing field, wrong type or unexpected value fail?
Missing security-critical information generally fails. However, the parser does not enforce strict JSON types everywhere.

For example, lines 206 and 209 use:
Buffer.from(first.verifier, 'base64')
Buffer.from(first.signature, 'base64')


Node.js also accepts byte arrays as input to Buffer.from().

I tested this by replacing the base64 strings in the logged evidence with JSON arrays containing the exact same bytes.

Results:
Input	Result
Signature as base64 string	Accepted
Same signature as numeric byte array	Accepted
Certificate as base64 string	Accepted
Same certificate as numeric byte array	Accepted
These were valid underlying cryptographic bytes.

This does not let an attacker forge a signature or certificate. It means the parser accepts a representation that is not the expected npm JSON schema.

Other examples:
- Unknown non-critical certificate extensions are allowed.
- Unknown JSON fields are generally ignored.
- Bundle mediaType and kindVersion are not independently enforced, although the logged body and payload type are checked.
Unknown critical certificate extensions are rejected.

My recommendation is to add explicit string-type checks and, if canonical wire-format enforcement is desired, canonical base64 validation.

This is a strictness issue, not a demonstrated release-integrity bypass.
h. Do the callers supply the right expected values?
Yes. I found no expected identity field being copied from the certificate or logged statement.

The important caller relationships are:
Expected value	Source
Repository	release-common.ts constant
Repository ID	release-common.ts constant
Owner ID	release-common.ts constant
Workflow path	release-common.ts constant
Tag/ref	Release version, combined with expected tag format
Commit	Maintainer-supplied --commit
Event	Constant workflow_dispatch
Environment	Constant npm-publish
Run ID	Stage record
Run attempt	Stage record
Package name	Release package list
Package version	Release record
SHA-512	Actual staged/published tarball
In release-common.ts:225–243, expectedRelease() constructs the expected identity.

The staged caller invokes it at:

scripts/verify-staged.ts:138

The published caller invokes it at:

scripts/verify-published.ts:148

The run ID and attempt are taken from the stage/approval record, not from the certificate itself.

They are then compared against the certificate claim.

Additionally, releaseRunProblems() checks the run against GitHub's reported workflow path, event, branch, commit, status and conclusion.

The stage record parser requires positive run IDs and attempts. The published caller also validates the approval record and release commit.
Tarball digest handling
The staged caller:
- Downloads the staging.
- Calculates its integrity.
- Compares it against the recorded build digest.
- Derives SHA-512 from the actual downloaded tarball.
- Passes that digest to verifyProvenance().
The published caller similarly calculates integrity from the actual registry tarball.

This is correct.

I found no circular dependency in which the expected commit, workflow, tag or run is obtained from the certificate being verified.
5. Findings and severity
Finding F-01 — Incomplete certificate identity claim verification

Medium
 Confirmed

Location: scripts/provenance/verify.ts:94–109

Relevant code:
same('issuer', claim(8, 'issuer'), ISSUER);
same('repository', claim(12, 'repository'), repository);
same('repository id', claim(15, 'repository id'), expected.repositoryId);
// ...
same('runner', claim(11, 'runner'), 'github-hosted');
same('environment', textExtension(certificate, `${FULCIO}.23`), expected.environment);


The verifier does not inspect:
- OID .22: source repository visibility.
- OID .24: original OIDC token subject.
I confirmed that changing these values in otherwise valid synthetic evidence does not cause rejection.

Impact: The certificate can contain inconsistent identity metadata and still be accepted. This weakens the documented claim that every identity claim is checked.

It does not independently allow a different workflow, tag, commit or run to pass.

Recommended change:
1. Extend ExpectedRelease with an explicit token-subject policy.
2. Check OID .24 against the expected subject.
3. Decide whether .22 must equal public.
4. Add tests for incorrect and missing values.
5. Update TestSigstore to generate the new claims.
I would address this before pinning the verifier.
Finding F-02 — Noncanonical JSON field types accepted

Low
 Confirmed

Location: scripts/provenance/verify.ts:206–210

Relevant code:
const pem = Buffer.from(first.verifier, 'base64').toString('utf8');

return {
  payloadHash: hash.value,
  signature: Buffer.from(first.signature, 'base64'),
  certificate: guarded('certificate', () => parsePemCertificate(pem)),
};


The implementation does not explicitly require first.verifier and first.signature to be strings.

Impact: JSON numeric arrays containing the correct underlying bytes are accepted.

This does not compromise cryptographic verification.

Recommended change: Require strings before base64 decoding and reject noncanonical representations.
Finding F-03 — Missing isolated tests for some malformed fields

Low
 Confirmed

The following checks do not have direct isolated negative tests:
- Missing payloadHash.value.
- Missing first.signature.
- Missing first.verifier.
- Missing bundle payload.
- Zero bundle signatures as the only malformed condition.
- Wrong JSON types for signature and certificate fields.
Some of these still fail through subsequent operations, so I found no security bypass.

However, direct tests would make the intended validation behaviour much clearer and protect it against future refactoring.
6. Task 3 — Test coverage assessment
3a. Would a test fail if each check were removed?
I mapped the checks to the existing tests in scripts/test/provenance.test.ts.
Subject and transparency log
Check	Existing test
SHA-512 format, line 221	refuses to work with anything but a SHA-512
Trusted log validity, line 222	trusts a log key only while it was valid
Signed entry timestamp	rejects an entry whose body, time, index, or log was changed
Checkpoint signature	rejects a checkpoint that the log did not sign, under its own name and key
Inclusion proof	rejects an inclusion proof that does not verify
Merkle proof completeness	follows inclusion proofs of every position in trees of 1 to 33 entries
Missing inclusion proof/checkpoint/SET	rejects a missing inclusion proof, checkpoint, or signed timestamp
Invalid numeric fields	rejects numbers and lists that are none
Log response parsing	rejects an answer with two entries, and one that the log calls an error
Unreachable/missing log	rejects a missing entry, an unreachable log, and an unreadable answer
Logged attestation structure
Check	Existing test
Entry kind	rejects correctly logged entries that are not one npm attestation
API version	Same test
Hash algorithm	Same test
Exactly one signature	Same test, with zero and multiple signatures in the logged entry
Required hash value	No direct isolated test
Required signature field	No direct isolated test
Required verifier field	No direct isolated test
PEM certificate structure	Same test, duplicate PEM certificate case
Certificate verification
Check	Existing test
Signing-time validity	must have been valid at the logged signing time
Valid DER dates	must have dates that exist, whatever they would be compared with
Trusted authority	must come from a trusted authority, not from one with the same name
Complete chain	needs a complete chain, in order, that is trusted at that time
CA constraints and path length	must have authorities that may issue it, and were valid themselves
Code-signing usage	must be for signing code, and not an authority itself
Critical extensions	must have no unknown critical extension and no extension twice
Certificate structure	must have exactly the structure that Sigstore issues
CT timestamp	must have been timestamped by a certificate log that was trusted then
Identity verification
Check	Existing test
Issuer	rejects the issuer when it is another one
Repository	rejects the repository when it is another one
Repository ID	rejects the repository id when it is another one
Owner	rejects the owner when it is another one
Owner ID	rejects the owner id when it is another one
Ref	rejects the ref when it is another tag and branch variant
Commit	rejects the commit when it is another one
SAN workflow identity	rejects the workflow identity when it is another file
Signing workflow	rejects the signing workflow when it is a called one
Signing workflow commit	Same parameterized identity test
Top-level workflow	rejects the top-level workflow when it is a calling one
Top-level workflow commit	Same parameterized identity test
Event	rejects the event when it is another one
Runner	rejects the runner when it is a self-hosted one
Environment	rejects the environment when it is none, plus other environment variants
Run ID	rejects the run when it is another one
Run attempt	rejects the run when it is another attempt
Missing claims	rejects a certificate without one of the claims
SAN multiplicity/type	rejects more or other names than one URI
Different expected release	rejects evidence of a whole other release, however consistent it is
The existing identity tests are particularly good.

They do not merely test a certificate from another repository. They change individual claims while retaining the rest of the evidence.
Statement and signature
Check	Existing test
Statement hash	rejects a tarball with one changed bit
Package name/version	rejects an attestation of other bytes, another package, or another version
SHA-512 statement	rejects an attestation of other bytes, another package, or another version
DSSE signature	rejects an attestation signed with another key than the certificate
The real recorded evidence tests also provide an independent check of the statement builder.
Bundle verification
Check	Existing test
One log entry	rejects a bundle whose statement, signature, or certificate is not the logged one
One signature	Same test, multiple signatures
Payload presence	No isolated test
Payload type	Same test
Payload hash	Same test
Signature binding	Same test
Certificate binding	Same test
The bundle test is useful because it checks that the bundle cannot independently replace the logged statement, signature or certificate.
Checks without direct test coverage
The important gaps are:
1. OID .22 and .24 identity policy — currently not checked at all.
2. Missing logged hash value.
3. Missing logged signature field.
4. Missing logged verifier field.
5. Missing bundle payload.
6. Zero bundle signatures as an isolated case.
7. Wrong JSON field types for the signature and certificate.
The existing test suite is otherwise extensive.
3b. Could shared code in sigstore.ts hide errors?
Yes. There is shared-code risk, but the recorded public evidence tests substantially mitigate it.

The helper explicitly imports:
import { encodeDer, TAG } from '../../provenance/der.ts';


and:
import {
  npmProvenanceStatement,
} from '../../provenance/verify.ts';


This creates two shared-code dependencies.
Shared dependency 1: Statement construction
The helper creates its synthetic statements using the verifier's own npmProvenanceStatement().

Consequently, if that function accidentally omitted a required npm provenance field, synthetic tests could still pass.

The helper would generate an incorrect statement, sign it, and the verifier would rebuild the same incorrect statement.

This is a genuine shared-test weakness.

However, there is an important independent safeguard.

The test suite contains three real recorded provenance fixtures:
rollup 5.2.1

Real package evidence from rollup/rollup.
@playwright/test 1.66.1

Real package evidence from microsoft/playwright.
@biomejs/biome 2.6.12

Real package evidence from biomejs/biome.

These fixtures were not produced by the test helper.

They provide independent evidence against the real Sigstore trust root.

I independently executed verification of all three fixtures using the repository's actual provenance modules.
3/3 passed
Fixture	Verification result
rollup 5.2.1	PASS
'@playwright/test 1.66.1	PASS
'@biomejs/biome 2.6.12	PASS
This is meaningful independent validation of the npm statement reconstruction.
Shared dependency 2: DER encoding
The helper also shares the DER encoder.

This could hide some problems in synthetic certificate construction.

However, the real certificate fixtures exercise the verifier's DER parser and certificate-transparency payload reconstruction against independently produced certificates.

This reduces the shared-code risk.
Additional observation
The helper manually constructs DSSE pre-authentication encoding instead of importing dssePayload().

That is beneficial: the DSSE payload construction is not completely self-referential between the test helper and verifier.

Conclusion on tests: The shared statement-builder risk is real, but the three independently recorded package fixtures are an important safeguard. I would retain them and add a few more independent fixtures when practical.
7. Experiments performed
I performed additional experiments beyond reading the source and tests.

These were local, offline experiments using Node.js and the repository's own modules.
Experiment	Result
Verify valid synthetic provenance	PASS
Verify real Rollup fixture	PASS
Verify real Playwright fixture	PASS
Verify real Biome fixture	PASS
Change bundle payload to another identical statement	PASS, expected
Change bundle signature to another attestation's signature	REJECT
Change bundle certificate to another attestation's certificate	REJECT
Change bundle logged body	REJECT
Change OID .22 without changing other claims	ACCEPT
Change OID .24 without changing other claims	ACCEPT
Replace signature string with equivalent byte array	ACCEPT
Replace certificate string with equivalent byte array	ACCEPT
I did not run Vitest.

I did not run:
- npm stage
- npm publish
- npm trust
- Any GitHub workflow.
- Any approval action.
No repository files or remote resources were modified.
8. Final assessment
Security posture
Area	Assessment
SHA-512 subject validation	Good
Transparency-log authentication	Good
Merkle inclusion verification	Good
Signed checkpoint verification	Good
Certificate chain verification	Good
Certificate validity time	Good
Certificate transparency	Good
Signing certificate usage	Good
Repository/workflow identity	Good
Run and attempt verification	Good
Statement reconstruction	Good
DSSE signature verification	Good
Bundle/log binding	Good
Complete identity extension policy	Needs work
Strict JSON input validation	Minor improvement
Test independence	Good, with caveats
What should change before pinning?
I recommend three concrete changes.
1. Complete certificate identity checks
Required

- Define and check OID .24.
- Define the policy for OID .22.
- Add corresponding negative tests.
  2. Enforce JSON field types
  Recommended
- Require string values for base64 fields.
- Reject noncanonical representations.
  3. Complete malformed-input tests
  Recommended
- Add isolated missing-field tests.
- Add zero-signature bundle test.
- Add wrong-type tests.
- Retain all three recorded public evidence fixtures.

Final verdict
Suitable after named changes
Not yet ready to pin unchanged
The cryptographic verification architecture is sound, and I found no demonstrated way to approve a different workflow, tag, commit or run through verifyProvenance().

The missing OID .24 comparison is the reason I would not select this exact commit as the final pinned verifier without changes.

I would not recommend redesigning the verification mechanism.

The existing implementation correctly connects:
- The npm package digest.
- The SLSA provenance statement.
- The DSSE signature.
- The Fulcio certificate.
- The transparency-log entry.
- The signed checkpoint and inclusion proof.
- The expected GitHub release identity.
The changes needed are relatively contained.

One final qualification: The existing accepted limitations remain accepted in this assessment. I did not identify a worse instance of the documented old-metadata, supported-key or clean-build limitations.

The full Vitest suite should still be run under Node.js 22.18 or later after the recommended changes, before the resulting commit is selected as the pinned verifier.
