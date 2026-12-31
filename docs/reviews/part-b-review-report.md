# **YourSearch security review report**

Not suitable as-is

4 security findings

1 correctness finding

**Reviewed commit:** `cf8a2720bec5002f9fc9c1dae7e1d6363ca04277`

**Conclusion:** The change substantially improves the release verification process, and the new workflow-comparison logic is present in all four relevant entry points. However, I found a bypass involving Git tree objects, an exploitable denial-of-service condition in the tarball parser, and an SSRF exposure. There is also an important mismatch between what the runbook promises and what the staged verifier actually establishes.

I would not approve this commit as the pinned verifier until the High-severity finding is fixed and the other security issues are addressed.

# **1. Review identity and methodology**

| Item            | Result                                     |
| --------------- | ------------------------------------------ |
| Company         | OpenAI                                     |
| Model           | GPT-6                                      |
| Review date     | 31 December 2026                           |
| Repository      | `Mahipkaushal/yoursearch`                  |
| Before commit   | `0168d9adf1f811773dba252978405f632e8e91c2` |
| Reviewed commit | `cf8a2720bec5002f9fc9c1dae7e1d6363ca04277` |
| Scripts tree    | `5aac3b1fac417739db883f8b1606542b97e2e322` |

Repository identity verified

I extracted the supplied repository bundle and cloned it locally.

The actual Git results were:

```plaintext
HEAD:
cf8a2720bec5002f9fc9c1dae7e1d6363ca04277

HEAD:scripts:
5aac3b1fac417739db883f8b1606542b97e2e322
```

Both match the identifiers in your request.

I also checked the Git diff between the two commits. It matches the supplied change description.

### **How I conducted the review**

1. Read all five supplied text attachments.
2. Extracted and inspected the complete Git repository.
3. Compared the previous and current implementations.
4. Followed the four release-verification entry points through their shared functions.
5. Examined the tests and their stand-ins.
6. Conducted independent experiments involving Git object types and malformed tarball parsing.
7. Checked the SemVer specification and npm documentation for version-handling assumptions.

**Tests were not executed.**

The available environment has:

```plaintext
Node.js: v22.16.0
pnpm:    not installed
```

The project requires Node.js 22.18 or later and pnpm 11.29.0. The tests also require network access.

I did not claim to have run the project's test suite.

# **2. Attachment completeness**

I checked the final attachment markers and the last numbered source lines.

All attachments complete

| Attachment | Contents                                 | Read status     |
| ---------- | ---------------------------------------- | --------------- |
| B1         | Changes and documentation diff           | Full, 346 lines |
| B2         | Six release-verification source files    | Full, all six   |
| B3         | Program tests, lines 1–853               | Full            |
| B4         | Program tests, lines 854–1664            | Full            |
| B5         | Other tests, helper and package manifest | Full, all three |

Source-file coverage:

| Source file                                 | Last line |
| ------------------------------------------- | --------- |
| `scripts/pinned-verifier.ts`                | 309       |
| `scripts/verify-staged.ts`                  | 213       |
| `scripts/verify-published.ts`               | 182       |
| `scripts/verify-partial.ts`                 | 201       |
| `scripts/check-assessment.ts`               | 286       |
| `scripts/release-common.ts`                 | 260       |
| `scripts/test/release-entry-points.test.ts` | 1664      |
| `scripts/test/release-verification.test.ts` | 668       |
| `scripts/test/helpers/release.ts`           | 49        |
| `scripts/package-manifest.ts`               | 308       |

All five attachments ended with their specified `END OF ATTACHMENT` line.

# **3. Findings**

## **Finding 1 — High: Git tree objects can bypass the reviewed-workflow comparison**



High severity

Confirmed



This is the most important finding in the change.

### **Affected files**

`scripts/pinned-verifier.ts`

Lines 76–83:

```typescript
export function assertReviewedWorkflow(release: string, verifier: string): void {
  const [reviewed, released] = [verifier, release].map((commit) =>
    git('ls-tree', '--full-tree', commit, '--', RELEASE_WORKFLOW),
  );
  if (reviewed === '') throw new Error(`the verifier ${verifier} has no ${RELEASE_WORKFLOW}`);
  if (released !== reviewed) {
    throw new Error(
      `${RELEASE_WORKFLOW} of the release is not the one that was reviewed with the verifier ${verifier}. See RELEASING.md, "The verifier clone".`,
    );
  }
}
```

`scripts/pinned-verifier.ts`, lines 215–220:

```typescript
export function parseApprovalRecord(text: string): ApprovalRecord {
  const record = parseStageRecord(text, 'approval record') as ApprovalRecord;
  commitId(record.commit, 'the commit of the approval record');
  commitId(record.verifier, 'the verifier of the approval record');
```

`scripts/release-common.ts`, lines 185–190:

```typescript
export function commitId(value: string | undefined, name: string): string {
  if (value === undefined || !/^[0-9a-f]{40}$/.test(value)) {
    throw new Error(`${name} must be a full commit id, not "${String(value)}"`);
  }
  return value;
}
```

### **Root cause**

The implementation validates that the verifier identifier is 40 hexadecimal characters.

It does not validate that the Git object actually represents a commit.

This matters because:

`git ls-tree`**&#x20;accepts tree objects as well as commits.**

A Git tree object can therefore be supplied as the verifier identifier.

### **Reproduction**

I tested this against the supplied repository.

First:

```bash
git rev-parse cf8a2720bec5002f9fc9c1dae7e1d6363ca04277^{tree}
```

Result:

```plaintext
832e6b8a6148ee814fc79afbe833a9f2d85809f2
```

Then I ran:

```bash
git ls-tree --full-tree \
  cf8a2720bec5002f9fc9c1dae7e1d6363ca04277 \
  -- .github/workflows/release.yml
```

And:

```bash
git ls-tree --full-tree \
  832e6b8a6148ee814fc79afbe833a9f2d85809f2 \
  -- .github/workflows/release.yml
```

Both returned:

```plaintext
100644 blob c3c7e4dc543aafc192d8283acaa2cbce819105cc
.github/workflows/release.yml
```

I also verified the object types:

```plaintext
832e6b8a6148ee814fc79afbe833a9f2d85809f2 -> tree

cf8a2720bec5002f9fc9c1dae7e1d6363ca04277 -> commit
```

The comparison therefore succeeds with a tree object.

### **How this affects the release checks**

The problem is specifically exposed through `verify-published.ts`.

At `pinned-verifier.ts:248–265`:

```typescript
const author = writtenBy ?? verifier;

if (approval.verifier !== author || approval.verifier === commit) {
  throw new Error(...);
}

assertReleaseCommit(version, commit);
assertReviewedWorkflow(commit, approval.verifier);
```

`verify-published.ts:145` passes the optional `--approved-by` argument:

```typescript
const { approval } = await recordedRelease(option('approved-by'));
```

An attacker who can provide a forged approval record can set:

```json
{
  "verifier": "<release commit's root tree hash>"
}
```

The operator would also have to supply that value through `--approved-by`.

The following checks then happen:

1. The identifier passes the 40-character hexadecimal validation.
2. `--approved-by` matches the record.
3. The tree hash is different from the release commit hash.
4. Git accepts the tree object in `ls-tree`.
5. The workflow entry matches the release commit's own workflow entry.
6. The reviewed-workflow comparison succeeds.

The comparison has now established nothing about whether a verifier commit containing that workflow was independently reviewed.

The remaining release checks still execute. This finding bypasses the workflow-review gate, not the independent digest and provenance checks.

### **Which scripts are affected?**

| Script                | Vulnerable?            | Reason                                                                       |
| --------------------- | ---------------------- | ---------------------------------------------------------------------------- |
| `verify-staged.ts`    | No                     | Uses the actual pinned checkout commit                                       |
| `verify-published.ts` | **Yes, conditionally** | `--approved-by` accepts a tree object                                        |
| `verify-partial.ts`   | No                     | Requires the approval record's verifier to equal the current pinned verifier |
| `check-assessment.ts` | No                     | Same restriction through `recordedRelease()`                                 |

The normal runbook instructs the maintainer to use verifier commits from an external note. Following that procedure protects against this particular substitution.

However, the script itself does not enforce that requirement.

### **Recommended correction**

Validate the object type, not merely its hexadecimal format.

For example, require:

```bash
git cat-file -e <id>^{commit}
```

And preferably confirm the resolved commit ID is exactly the supplied identifier.

The verifier field should never accept a tree, blob or tag object.

**Conclusion:** This is a genuine bypass in the `verify-published.ts` workflow-review check under the forged-record/alternate-verifier scenario.

## **Finding 2 — Medium: Malformed tarball can hang the verification process indefinitely**



Medium severity

Confirmed experimentally



### **Affected file**

`scripts/package-manifest.ts`

Lines 103–120:

```typescript
export function readTarball(gzipped: Uint8Array): Map<string, Buffer> {
  const data = gunzipSync(gzipped);

  ...

  while (offset + 512 <= data.length) {
    if (data.subarray(offset, offset + 512).every((byte) => byte === 0)) break;

    const name = text(offset, 100);
    const size = Number.parseInt(text(offset + 124, 12).trim() || '0', 8);

    ...

    const body = data.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
```

### **Problem**

The parser accepts a negative tar entry size.

It does not check that:

- The size is non-negative.
- The size is a valid octal field.
- The size is within the remaining archive.
- The offset advances on every iteration.

Consider a tar header whose size field contains:

```plaintext
-1001
```

This is interpreted as negative 513 in decimal.

The offset calculation becomes:

\\[ 512+\left\lceil\frac{-513}{512}\right\rceil \times512 \\]

Which evaluates to:

\\[ 512-512=0 \\]

The offset never advances.

The loop processes the same header indefinitely.

### **Actual experiment**

I constructed a gzip-compressed 512-byte tar header with:

- A regular-file entry.
- A negative size field.
- No additional archive entries.

I invoked `readTarball()` using Node.js.

The process did not return.

I terminated it using a two-second timeout.

Result:

```plaintext
exit=124
```

Reproduced

### **Why this is exploitable**

The published-package verification path invokes the parser even when provenance verification has already failed.

`scripts/verify-published.ts`, lines 125–128:

```typescript
await attempt(() => {
  problems.push(...tarballProblems(name, version, tarball));
  problems.push(...registryManifestProblems(served, tarball));
});
```

This means a malicious npm registry response can supply a malformed tarball and prevent verification from completing.

The attacker does not need a valid Sigstore signing key to trigger this particular denial of service.

There is another resource-exhaustion concern at line 104:

```typescript
const data = gunzipSync(gzipped);
```

There is no explicit decompressed-size limit.

A small compressed archive can expand into a much larger allocation.

### **Recommended correction**

At minimum:

```typescript
if (!Number.isSafeInteger(size) || size < 0) {
  throw new Error('invalid tar entry size');
}

const nextOffset = offset + 512 + Math.ceil(size / 512) * 512;

if (nextOffset <= offset || nextOffset > data.length) {
  throw new Error('invalid tar archive bounds');
}
```

Also introduce a decompression-size limit or use bounded streaming decompression.

Add tests for:

- Negative sizes.
- Invalid octal fields.
- Entries extending beyond archive bounds.
- Oversized decompressed content.
- Malformed PAX headers.

## **Finding 3 — Medium: npm-controlled redirects can reach internal network services**



Medium severity

Confirmed by code inspection



### **Affected file**

`scripts/verify-published.ts`

Lines 51–54:

```typescript
export async function get(url: string, fetcher: typeof fetch): Promise<Response> {
  const response = await fetcher(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
  return response;
}
```

Lines 98–101:

```typescript
if (dist?.tarball === undefined) throw new Error(`${version} is not on the registry`);
if (!dist.tarball.startsWith(`${REGISTRY}/`)) throw new Error('unexpected tarball location');

const tarball = Buffer.from(await (await get(dist.tarball, fetcher)).arrayBuffer());
```

### **Problem**

The initial tarball URL is checked against the npm registry hostname.

However, the request follows HTTP redirects.

The final response URL is never checked.

An attacker controlling npm's response could supply:

```json
{
  "dist": {
    "tarball": "https://registry.npmjs.org/package/file.tgz"
  }
}
```

The registry could then return a redirect to an internal endpoint, for example:

```plaintext
http://127.0.0.1:8080/
```

The URL passes the initial prefix check.

The subsequent request follows the redirect.

This creates an SSRF exposure from the maintainer's verification computer.

The same general issue applies to other requests made through `get()`.

### **Impact**

The script can be induced to make requests to:

- Localhost services.
- Internal network services.
- Other reachable HTTP endpoints.

I did not demonstrate credential extraction or arbitrary code execution. The confirmed issue is the uncontrolled cross-origin redirect.

### **Recommended correction**

Use an explicit redirect policy.

For example:

- Reject redirects entirely for registry responses, or
- Follow redirects manually while validating every destination.
- Require HTTPS.
- Restrict the final destination to an explicitly approved hostname.
- Reject private, loopback and link-local destinations.

Do not rely exclusively on checking the initial URL.

## **Finding 4 — Medium:&#x20;**`verify-staged.ts`**&#x20;does not establish that the staging is pending**



Medium severity

Confirmed code/documentation mismatch



### **Affected file**

`scripts/verify-staged.ts`

Lines 99–109:

```typescript
const items = staged.list(name);
const pending = Array.isArray(items) ? (items as Array<Record<string, unknown>>) : [];

if (pending.length !== 1) {
  problems.push(`${String(pending.length)} pending staged versions, expected exactly one`);
}

const [item] = pending;
const staging = { id: stageId, packageName: name, version, tag: 'latest' };

for (const [key, value] of Object.entries(staging)) {
  if (item !== undefined && item[key] !== value) {
    problems.push(`staged ${key} is ${String(item[key])}, expected ${value}`);
  }
}
```

The code validates:

- Exactly one returned staging.
- Correct staging ID.
- Correct package name.
- Correct version.
- Correct tag.

It does not inspect the staging's `status` field.

### **Documentation mismatch**

`RELEASING.md`, line 410:

> For every package the script then requires exactly one pending staged version, the checked bytes, and complete provenance.

The script does not establish the word *pending* through the returned status field.

This is particularly relevant because `verify-partial.ts` explicitly acknowledges that npm's status values are undocumented.

`RELEASING.md`, line 457:

> The script does not know what such a word means, so it only stops.

The partial verifier compares statuses between packages but does not interpret their meaning.

### **Why this matters**

If npm returns a staging entry with the correct ID, package, version and tag but a status that does not mean pending, `verify-staged.ts` does not reject it on that basis.

The tests do not establish that real npm behaves differently.

This is conditional on npm's actual staging response semantics, which have not been observed.

I therefore classify this as a documentation and verification gap, rather than claiming that a real npm approval-state bypass has been demonstrated.

### **Recommended correction**

Until npm's actual response contract is observed, the documentation should say:

**Exactly one matching staging is listed.**

It should not promise that the script independently establishes that the staging is pending.

If npm provides a documented status contract, validate it explicitly and add tests for missing and unexpected status values.

## **Finding 5 — Low: Valid SemVer build metadata is classified as newer**



Low severity

Confirmed



### **Affected file**

`scripts/verify-published.ts`

Lines 62–68:

```typescript
export function isNewer(version: string, than: string): boolean {
  const release = /^(\d+\.\d+\.\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(version)?.[1];
  if (release === undefined) return true;

  const parts = (text: string): number[] => text.split('.').map(Number);
  const [a, b] = [parts(release), parts(than)];
  const index = a.findIndex((part, i) => part !== b[i]);

  return index !== -1 && (a[index] ?? 0) > (b[index] ?? 0);
}
```

### **What works**

The change correctly handles:

- Normal newer releases.
- Newer prereleases.
- Prereleases of the current release.
- Unknown version formats conservatively.

For example:

| Version compared with `0.1.0` | Result    | Correct? |
| ----------------------------- | --------- | -------- |
| `0.1.1`                       | Newer     | Yes      |
| `0.2.0-beta.1`                | Newer     | Yes      |
| `1.0.0-0`                     | Newer     | Yes      |
| `0.1.0-beta.1`                | Not newer | Yes      |
| `0.0.9`                       | Not newer | Yes      |

I found no case in the valid SemVer forms that makes this implementation classify a genuinely newer version as older.

### **The problem**

Build metadata is also valid SemVer.

For example:

```plaintext
0.0.9+build
```

SemVer specifies that build metadata does not affect precedence.

Therefore:

```plaintext
0.0.9+build < 0.1.0
```

But the current regular expression does not accept `+build`.

It returns `true` for this version, reporting it as newer.

This is a false positive, not a release-verification bypass.

The official SemVer specification explicitly defines build metadata and says it must be ignored when calculating version precedence.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://semver.org\&sz=32)

Semantic Versioning+1



### **Test issue**

`scripts/test/release-verification.test.ts`, lines 443–453:

```typescript
const others = [
  '0.1',
  '0.1.0.1',
  'v0.0.9',
  '0.0.9+build',
  '',
  '0.1.9007199254740993'
];
```

The accompanying comment says:

```typescript
// Not a version that npm accepts, so nothing shows that it is older.
```

That statement is incorrect for `0.0.9+build`.

npm's version field uses node-semver-compatible versions, and SemVer permits build metadata.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://docs.npmjs.com\&sz=32)

npm Docs+1



### **Recommendation**

Use a proper SemVer comparison implementation or extend the parser to handle build metadata correctly.

Add tests for:

- Older versions with build metadata.
- Equal versions with different build metadata.
- Prereleases with build metadata.
- Newer prereleases with build metadata.

This is primarily a correctness issue. It can unnecessarily block a release.

# **4. Task 1 — Review of the change**

## **1a. Can an unreviewed release workflow pass?**

| Script                | Answer                                                               |
| --------------------- | -------------------------------------------------------------------- |
| `verify-staged.ts`    | No, assuming the pinned verifier is used correctly                   |
| `verify-published.ts` | **Yes, through the tree-object substitution described in Finding 1** |
| `verify-partial.ts`   | No, under the normal pinned-verifier constraints                     |
| `check-assessment.ts` | No, under the normal pinned-verifier constraints                     |

The important improvement is that all four entry points now perform the workflow comparison through `recordedRelease()` or the corresponding staged check.

That part of the change is correct.

The problem is that the verifier identity supplied by an approval record is not required to be an actual Git commit.

## **1b. Can a forged record choose a commit?**

Yes, with important qualifications.

The approval record's verifier field must:

1. Be a 40-character lowercase hexadecimal identifier.
2. Match the expected author identifier.
3. Not equal the release commit.
4. Refer to an object available in the local Git object database.
5. Produce a matching workflow entry through `git ls-tree`.

The important distinction is:

- Without `--approved-by`, the record must name the current pinned verifier.
- With `--approved-by`, `verify-published.ts` permits a different identifier, provided it matches the record.

That second path is where the tree-object bypass exists.

The external note remains an important protection, as the runbook correctly says. However, the script does not enforce the note's identity or establish that the supplied verifier was independently reviewed.

## **1c. Is the comparison performed early enough?**

Yes, with one qualification.

The staged verifier checks:

```plaintext
Pinned checkout
    ↓
Release commit and tag
    ↓
Reviewed workflow comparison
    ↓
GitHub release run
    ↓
Current trusted root
    ↓
Staging and provenance checks
    ↓
Approval record
```

The later checks follow the same principle:

```plaintext
Pinned checkout
    ↓
Approval record
    ↓
Record identity
    ↓
Release commit and tag
    ↓
Reviewed workflow comparison
    ↓
GitHub release run
    ↓
Trusted root
    ↓
Package checks
```

The workflow comparison occurs before anything depends on the release workflow being trusted.

Git output handling is also generally sound:

- Missing verifier workflow: rejected.
- Missing release workflow: rejected through inequality.
- Invalid commit/tree-ish object: Git command fails.
- Git command errors: exceptions propagate.
- Empty output for both sides: the verifier-empty check rejects it.

I found no empty-output or ordinary ambiguous-output bypass.

The problem is the type of object passed to Git, not an ambiguous result from Git.

## **1d. Can&#x20;**`isNewer()`**&#x20;classify a newer version as older?**

**I found no such bypass in the valid version forms examined.**

The conservative fallback returns `true` for unrecognized formats.

The main defect is the opposite: valid older versions containing build metadata can be classified as newer.

The callers treat `true` as a hard release-verification failure:

- `verify-published.ts`, line 94.
- `verify-partial.ts`, line 109.

Therefore, the consequence is unnecessary release rejection, not acceptance of a newer version.

## **1e. Did the change break or weaken anything?**

I found no regression in the intended workflow-comparison behavior.

The new behavior is preferable:

- The staged verifier compares against its pinned verifier.
- The published verifier compares against the verifier named in the approval record.
- A newer verifier can be used without silently changing which workflow was originally reviewed.
- Partial verification and assessment use the same shared enforcement.

The build-metadata handling introduces a false-positive rejection, described in Finding 5.

The tree-object acceptance is a security weakness in the new enforcement.

## **1f. Does&#x20;**`RELEASING.md`**&#x20;describe the scripts accurately?**

Mostly, but two qualifications are necessary.

**First:** The statement that the staged verifier requires exactly one pending staging is stronger than the implementation. It checks one matching listed staging, not its pending status.

**Second:** The statement that the release workflow must match the workflow at the verifier commit assumes that the identifier is an actual commit. The code currently permits tree objects.

The prerelease documentation is broadly accurate, although the implementation is more conservative than true SemVer precedence for build metadata.

# **5. Task 2 — Review of all scripts**

## **2a. What does verify-staged check that later verifiers rely on?**

There are two particularly important checks.

### **A. Staged bytes against the CI build digests**

`scripts/verify-staged.ts`, lines 135–142:

```typescript
if (record.version !== digests.version) {
  throw new Error(...);
}

...

const wanted = {
  version: record.version,
  integrity: digests.packages[index]?.integrity
};

checks.push(await checkStaging(
  staging,
  wanted,
  expected,
  staged,
  trust,
  fetcher
));
```

The staged tarball is compared against the CI-produced digest.

Later, `verify-published.ts` checks the published bytes against the integrity stored in the approval record.

It does not independently retrieve and compare the original CI digest artifact.

### **B. Exact staging identity**

`checkStaging()` verifies that the npm listing contains exactly one matching staging.

It checks its ID, package, version and tag.

The later checks cannot reconstruct the complete pre-approval staging state.

### **Why this matters**

An approval record is unauthenticated.

A forged record can claim that `verify-staged.ts` performed those checks, even though it did not.

The later checks independently verify the published bytes and provenance against the record, but they cannot prove that the record's values originated from a successful staged verification.

This is consistent with your explicitly accepted limitation:

> An approval record is not authentic. A forged one can claim that verify-staged.ts ran.

I do not consider this a new finding. It is an important residual property of the architecture.

## **2b. Do errors and unexpected answers fail?**

The general error-handling strategy is good.

Most important failures either throw or are collected as problems, and the entry points set a non-zero exit status.

Examples include:

- Invalid JSON.
- Missing approval files.
- Incorrect package counts.
- Invalid staging identifiers.
- Missing registry versions.
- Invalid provenance.
- Wrong GitHub run identity.
- Invalid trusted-root metadata.
- Unexpected package manifests.
- Unavailable npm commands.

There are two qualifications:

1. The staging status is not required or interpreted by `verify-staged.ts`.
2. Unknown additional fields in some record objects are ignored rather than rejected.

The second is not itself a demonstrated security bypass, because the unknown fields do not affect the checks.

The first is the documentation mismatch in Finding 4.

## **2c. Can external data reach dangerous sinks?**

| Data source              | Destination       | Assessment                             |
| ------------------------ | ----------------- | -------------------------------------- |
| npm package names        | Shell command     | Restricted to fixed package names      |
| Stage IDs                | Shell command     | UUID validated                         |
| GitHub run IDs           | Git/API arguments | Positive integer validated             |
| Approval record          | File path         | No record-controlled path construction |
| Approval record verifier | Git parser        | Tree-object issue, Finding 1           |
| npm tarball              | Tar/gzip parser   | DoS, Finding 2                         |
| npm tarball URL          | HTTP fetch        | Redirect SSRF, Finding 3               |
| Assessment JSON          | JSON parser       | Errors fail closed                     |
| Sigstore data            | Provenance parser | No shell execution identified          |

I found no conventional shell-injection path through package names or stage IDs.

The shell invocation in `pinned-verifier.ts:92–104` uses interpolated command strings, but the relevant arguments are fixed or validated.

The tarball parser does not extract files onto the filesystem. Tar paths are stored in an in-memory map, so I did not find a conventional tar path-traversal write vulnerability.

However, the parser and redirect issues described above are real.

## **2d. Can verify-partial report a mixed state as verified when it is not?**

I did not find a deterministic state-classification bypass in the normal, consistent-response scenario.

The implementation distinguishes:

- Published.
- Staged.
- Unclear.

For published packages it calls the complete published-package verifier.

For staged packages it calls `checkStaging()`, which checks the recorded staging ID, package name, version, tag, bytes and provenance.

It also rejects packages that are simultaneously published and listed as staged.

The mixed-state tests exercise these conditions.

However, two limitations remain.

**First:** The registry and npm observations are sequential, not an atomic snapshot. The script cannot guarantee that both services describe exactly the same instant.

**Second:** It cannot distinguish a staging with no approval request from a staging with an unanswered approval request.

The second limitation is explicitly acknowledged in the code and runbook. I am not reporting it as a new finding.

The report wording is appropriately careful:

```plaintext
listed as staged, verified
```

It does not claim that no approval request is open.

# **6. Task 3 — Review of the tests**

## **3a. Coverage of important checks**

The test suite is considerably more comprehensive than a typical release-script test suite.

Here is the coverage assessment.

| Important check                     | Relevant tests                                                   | Assessment                       |
| ----------------------------------- | ---------------------------------------------------------------- | -------------------------------- |
| Pinned verifier checkout            | `refuse to run from the release itself...`                       | Covered                          |
| Dirty verifier checkout             | `refuse to run with local changes...`                            | Covered                          |
| Checkout through links              | `still verify: by the path of the link...`                       | Covered                          |
| Reviewed workflow comparison        | `refuses a release whose workflow is not the one reviewed...`    | Covered                          |
| Correct workflow verifier selection | Same workflow test, newer/older scenarios                        | Covered                          |
| Approval record parsing             | `refuses an approval record that is missing, damaged...`         | Covered                          |
| Release commit/tag                  | `refuse a tag that is not on the commit...`                      | Covered                          |
| Release run identity                | `refuse a run that is not the successful release run...`         | Covered                          |
| Main ancestry                       | `refuse a release commit that is not on main`                    | Covered                          |
| Trusted root                        | `refuse when Sigstore names another trusted root...`             | Covered                          |
| Staging identity                    | `exits with 1 when the staged bytes, the staging...`             | Covered                          |
| Staged digest                       | `rejects another tarball...`                                     | Covered                          |
| Provenance                          | Multiple signature, identity and trust tests                     | Covered                          |
| Package manifest                    | `rejects a checked tarball whose manifest may not be published`  | Covered                          |
| Published integrity                 | `fails when a package is missing, substituted, or modified`      | Covered                          |
| Registry manifest                   | `rejects a registry manifest that is not the one in the tarball` | Covered                          |
| Newer versions                      | `rejects a newer version, a prerelease included...`              | Covered, with a test-data defect |
| Leftover staging                    | `rejects anything that is still staged...`                       | Covered                          |
| Partial state classification        | `stops when a package is in both states...`                      | Covered                          |
| Partial published verification      | `checks a published package as completely...`                    | Covered                          |
| Partial staged verification         | `checks a staged package as completely...`                       | Covered                          |
| Assessment outcome                  | Tests for A, B and C                                             | Covered                          |
| Assessment parsing                  | Missing and invalid assessment cases                             | Covered                          |
| Record immutability                 | `keeps every record...` and `never replaces a record`            | Covered                          |
| Output and exit codes               | Program-level tests                                              | Broadly covered                  |

### **Important missing tests**

I identified the following gaps:

1. A verifier identifier that is a Git tree object rather than a commit.
2. A malformed tar header containing a negative size.
3. A gzip decompression bomb.
4. A registry redirect to an unapproved destination.
5. A test establishing what staging status means for `verify-staged.ts`.
6. Valid older SemVer versions with build metadata.

These are not merely theoretical edge cases. The first three correspond to findings in this report.

## **3b. Would the new workflow tests detect removal from one script?**

**Yes.**

The important helper is:

`scripts/test/release-entry-points.test.ts`, lines 505–515.

```typescript
async function expectAllRefuse(
  scenario: Scenario,
  message: RegExp
): Promise<void> {
  for (const result of await Promise.all([
    verify('verify-staged', scenario),
    verify('verify-published', scenario),
    verify('verify-partial', scenario),
    verify('check-assessment', scenario),
  ])) {
    expectRefused(result, message);
  }
}
```

The new test uses this helper for:

- A different workflow.
- A verifier with no workflow.

Therefore, removing the comparison from any one of the four entry points causes the corresponding assertion to fail.

### **Does it test the wrong-commit problem?**

Yes, to a useful extent.

The newer/older verifier scenarios at lines 684–702 check that the workflow comparison uses the verifier that wrote the record, rather than blindly using the current verifier.

That is an important regression test.

However, the tests do not check that the supplied verifier identifier is actually a commit object.

The tree-object bypass remains undetected.

## **3c. What assumptions in the stand-ins could be wrong?**

This is one of the most important qualifications in the entire review.

### **npm stand-in**

The test replaces npm with a small local script.

It models:

- `npm stage list`.
- `npm stage download`.
- The returned staging identifiers.
- Tarball downloads.
- Command failures.

It does not establish the actual behavior of npm's staging and approval process.

In particular, it does not establish:

- Whether the actual output has the assumed shape.
- Whether all staging states appear in the listing.
- Whether statuses have stable meanings.
- Whether listing and download operations are consistent during approval.
- Whether an approval request can remain pending while the listing looks unchanged.

The runbook already acknowledges that actual npm staging has never been observed.

The tests cannot close this gap.

### **GitHub stand-in**

The tests use a local Git repository and recorded API responses.

This is good for testing deterministic identity comparisons.

It does not establish actual GitHub API behavior under:

- Eventual consistency.
- Permissions and token differences.
- Unexpected API response fields.
- Real workflow-dispatch behavior.
- Workflow runs initiated through unusual routes.

### **Sigstore stand-in**

`TestSigstore` is a synthetic implementation.

It is useful for exercising the verifier's logic, but it cannot establish that the actual Sigstore ecosystem will always return the same structures or behavior.

It does not replace real-world integration testing against:

- Sigstore's transparency log.
- Fulcio certificates.
- Trusted-root updates.
- Actual provenance bundles.
- Real npm provenance attestations.

### **Network stand-in**

The test network implementation uses pre-recorded answers.

It does not model:

- HTTP redirects.
- Real response streaming.
- Network timeouts and partial responses.
- Registry caching.
- Actual response consistency.
- Hostile redirect destinations.

This is particularly relevant to Finding 3.

### **Tarball stand-in**

`scripts/test/helpers/release.ts`, lines 7–16, generates simple valid tarballs.

It does not exercise malformed archive headers or decompression limits.

That is why the parser denial-of-service condition remains undetected.

## **3d. Is there a test that cannot fail or checks less than its name suggests?**

I did not identify a clearly vacuous test that cannot fail.

The tests generally contain meaningful assertions.

However, there are two qualifications:

**1. SemVer test**

The test at `release-verification.test.ts:443–453` incorrectly classifies `0.0.9+build` as a version npm does not accept.

It consequently does not test the correct precedence behavior for valid build metadata.

**2. npm integration claims**

The tests titled around staging and partial approval exercise the synthetic npm implementation, not actual npm staging.

The test names are reasonable descriptions of what the scripts do under the modeled inputs, but they should not be interpreted as proof of actual npm behavior.

# **7. Task 1–3 consolidated answers**

| Question                                    | Conclusion                                                                                                                              |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 1a. Unreviewed workflow passing?            | Yes, conditionally through the published verifier's tree-object bypass                                                                  |
| 1b. Can forged record choose verifier?      | Yes, within the object-availability and workflow-comparison constraints; `--approved-by` expands the choice                             |
| 1c. Comparison ordering and Git output?     | Ordering is correct; empty and failed outputs fail. Tree objects are the problem                                                        |
| 1d. Can newer version be called older?      | No valid SemVer false-negative found; older build-metadata versions can be falsely called newer                                         |
| 1e. Regressions?                            | No major intended behavior regression; conservative version false positives                                                             |
| 1f. Runbook accuracy?                       | Mostly accurate, but overstates pending-state verification                                                                              |
| 2a. Earlier checks later verifiers rely on? | Yes: CI digest comparison and exact staging identity; unauthenticated records can bypass their provenance                               |
| 2b. All errors fail?                        | Generally yes; staging status is not validated                                                                                          |
| 2c. Harmful data flows?                     | Yes: Git tree-object acceptance, tarball parser DoS and redirect SSRF                                                                   |
| 2d. Partial verification incorrect?         | No deterministic state-classification bypass found under consistent responses; known unanswered-request and snapshot limitations remain |
| 3a. Important check coverage?               | Broad, with the specific gaps listed above                                                                                              |
| 3b. Workflow regression tests?              | Yes, they detect removal from individual entry points and wrong verifier selection                                                      |
| 3c. Stand-in assumptions?                   | Significant, especially npm staging, redirects and real Sigstore behavior                                                               |
| 3d. Vacuous tests?                          | None identified; one SemVer test contains incorrect assumptions                                                                         |

# **8. Recommended changes before accepting the pinned verifier**

I would prioritize the following work.

## **Priority 1 — Mandatory security corrections**

1. **Require actual Git commits.**

   Validate `approval.verifier` and `--approved-by` as commit objects, not just 40-character object identifiers.
2. **Harden the tarball parser.**

   Reject negative sizes, invalid headers and out-of-bounds entries. Add bounded decompression.
3. **Restrict HTTP redirects.**

   Validate every redirect destination or disable redirects for registry requests.

## **Priority 2 — Verification accuracy**

1. Clarify whether npm staging status can be established. Do not describe the staging as pending unless the implementation verifies that.
2. Handle valid SemVer build metadata correctly.
3. Add regression tests for all the identified conditions.

## **Priority 3 — Real integration evidence**

1. Observe actual npm staging and listing behavior.
2. Validate actual npm provenance and Sigstore responses.
3. Test the real registry's redirect and publication behavior.

# **9. Final assessment**

Not suitable as-is

My assessment is that the current implementation is a meaningful improvement over the previous commit, but it is not yet suitable to serve as the pinned verifier.

The most important distinction is between the intended security design and what the implementation actually enforces.

The new workflow comparison correctly addresses the original architectural concern: later verification must not blindly trust an unauthenticated approval record to establish which workflow was reviewed.

However, accepting arbitrary Git tree objects as verifier identifiers undermines that protection.

Separately, the malformed-tarball and redirect findings mean an attacker controlling npm responses can interfere with the verification computer even without possessing Sigstore signing keys.

I would require the first three priority corrections before accepting the verifier candidate.

The remaining known limitations you listed are not being reclassified as new findings. In particular, I have not treated the unauthenticated approval record, unanswered approval requests, lack of observed npm staging behavior, or accepted TUF rollback risk as newly discovered defects.

**Bottom line:** The architecture is worth retaining. The new workflow comparison is directionally correct, and the test suite provides a good foundation. But the commit needs targeted security corrections and another independent review before it should become the pinned verifier.

No workflows were started, no npm staging or publication operations were performed, no approvals were made, and nothing was pushed or posted.
