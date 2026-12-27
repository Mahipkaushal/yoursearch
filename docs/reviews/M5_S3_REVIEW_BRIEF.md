# Review Brief: YourSearch Release Verification at `a694965`

**What you are asked to do:** decide whether the scripts that verify a YourSearch release can be relied on, and report every way in which a wrong release could pass them.

| | |
| --- | --- |
| Repository | `https://github.com/Mahipkaushal/yoursearch` (public) |
| Commit | `a694965c2761166115e3791e21728d0479786a2f` |
| Tree of `scripts/` | `178947108765b751b1eb0d36bb3d976cb770294a` |
| Tree of `scripts/provenance/` | `bc5d678fc0d47ef65a3449ba500696820dcefd68` |

Please review exactly this commit and name its full id in your report. The commit that the last review covered was never recorded, so that review cannot be counted for any commit. Please treat nothing as already reviewed.

**Who wrote this.** The code, its tests, the documents, and this brief were written by Claude Code for the maintainer. The project's records say that both earlier reviews were also done by instances of Claude Code. No audit by anyone else is recorded. If you are an AI tool yourself, or used one, please say which.

## 1. Background

YourSearch is a set of seven npm packages with one version. **Nothing has been published yet.** A release works like this:

1. GitHub Actions builds the seven tarballs and stages them on npm, with Sigstore provenance. Staged versions are not public.
2. The maintainer runs `verify-staged.ts` on their own computer. It compares the staged tarballs with the digests of the build, and verifies their provenance against Sigstore's transparency log.
3. The maintainer authorizes the approval separately, and approves each package on npm. This cannot be undone.
4. `verify-published.ts` checks what npm really published. If the approval stopped halfway, `verify-partial.ts` checks that state.

The scripts run from a separate clone at a commit that was reviewed before the release: the **pinned verifier**. A release therefore cannot bring its own verifier. Your review is one condition for using this commit as that pin.

The provenance check is the project's own code on `node:crypto`, without a Sigstore library. That makes it the most important part of this review.

## 2. Threat model

As the project understands it. Please say so if you think it is wrong or incomplete.

**A wrong release should be caught if an attacker can:**

- change the repository, the release commit, or the tag;
- run another workflow, job, or fork, or publish from another repository;
- get other files staged or published on npm;
- control the answers of npm, GitHub, or Sigstore's servers on the network, without the signing keys.

**Not covered:** a compromised computer of the maintainer, a compromised Sigstore signing key, or a broken Git, Node.js, or npm client. Provenance also shows only which job staged the files, and not that the build was clean.

## 3. Scope, most important first

### A. The verifier: about 2,700 lines, please read all of it

| Files in `scripts/` | What they do |
| --- | --- |
| `provenance/verify.ts` | The complete check for one tarball |
| `provenance/log-entry.ts` | Log entry, signed timestamp, checkpoint, inclusion proof |
| `provenance/certificate.ts`, `der.ts`, `error.ts` | Certificate chain, validity, certificate log, DER parsing |
| `provenance/trusted-root.ts`, `tuf.ts` | Trust data, and whether it is current |
| `provenance/trusted-root.json`, `tuf-root.json` | The two pinned trust files |
| `verify-staged.ts`, `verify-published.ts`, `verify-partial.ts` | The three checks the maintainer runs |
| `pinned-verifier.ts`, `release-common.ts` | Pinning, records, npm calls, tag and run checks |
| `package-manifest.ts`, `main-module.ts` | Reading tarballs and manifests; script start |

Questions to answer:

1. Can any input make a check pass for files that the expected workflow, tag, commit, and run did not sign?
2. Is each cryptographic step complete, and are the steps bound to each other? For example: could valid parts of different log entries be combined?
3. Does every error, missing field, or unexpected answer end in a failure?
4. Can data from npm, GitHub, the log, or a record file reach a shell command, a file path, or a parser in a harmful way?
5. Can a record of another release, another verifier, or a changed record be used?
6. Can `verify-partial.ts` report a mixed state as verified when it is not?
7. Do the two trust files equal Sigstore's own? Please compare them with `sigstore/root-signing` yourself. The expected values in section 6 come from this repository, so they are no independent evidence.

### B. The assessment check: `check-assessment.ts`

It reads a file in which the maintainer assesses open approval requests of other versions, and derives one of three outcomes. Can an incomplete or contradictory file give outcome A or B?

### C. The release tests

`release-entry-points`, `release-verification`, `provenance`, `tuf`, `check-assessment`, and `workflows` (`.test.ts`), with their helpers, in `scripts/test/`.

- Would the tests fail if an important check were removed?
- Do test helpers share code with the verifier in a way that could hide an error? The plan names the DER encoder and the provenance statement as shared.
- npm, GitHub, and Sigstore are replaced by stand-ins. Which of their assumptions could be wrong in reality?

### D. The runbook: `RELEASING.md`

Read "Approval gates", "The verifier clone", and "Staging and verifying" up to "Recovery".

- Does it describe what the scripts really do?
- Can a careful person follow it and still approve something that was not verified?
- Is a step missing, contradictory, or too complicated to do reliably under pressure?
- Does any text claim more protection than exists?

### E. The npm evidence note: `docs/reviews/M5_S3_NPM_STAGE_EVIDENCE.md`

It describes what the client of npm 11.21.3 sends when an approval fails. Please check its claims against the npm package itself.

### F. Test hardening: commit `9fb9bfb`

Separate and smaller. It fixes a race in browser tests and replaces time limits with exact checks in `packages/adapters` and `packages/runtime-browser`. Do the new checks still protect against what the old ones did?

**Optional context:** `.github/workflows/release.yml`, `release-verify.yml`, `release-preflight.ts`, and `check-published-install.ts`. The verifier trusts the identity of `release.yml`, so problems there matter, but no full review of them is asked for. The search product itself is out of scope.

## 4. Setup

Use two clones, because the verifier must work without installed dependencies.

```sh
# 1. For reading, and for running the verifier. Install nothing here.
git clone https://github.com/Mahipkaushal/yoursearch review
cd review
git switch --detach a694965c2761166115e3791e21728d0479786a2f
git rev-parse HEAD HEAD:scripts HEAD:scripts/provenance    # compare with the table at the top

# 2. For the tests. Needs Node.js 22.18 or later, and pnpm 11.29.0.
cd ..
git clone https://github.com/Mahipkaushal/yoursearch review-tests
cd review-tests
git switch --detach a694965c2761166115e3791e21728d0479786a2f
pnpm install --frozen-lockfile
pnpm build
pnpm exec vitest run scripts/test
```

The maintainer's side got 259 passing tests from the last command. The full CI run on this commit also passed on Linux, Windows, and macOS: [run 52088766859](https://github.com/Mahipkaushal/yoursearch/actions/runs/52088766859). Neither says anything about how npm really stages or publishes.

The three checks cannot pass today, because no YourSearch package exists on npm. Real provenance of other projects' packages is recorded in `scripts/test/fixtures/provenance/`.

If you want to see only what changed since the last pinned candidate:

```sh
git diff 78bc6b593f8dc8b2e204043ca5752a12b01b1d77 a694965c2761166115e3791e21728d0479786a2f -- scripts package.json .gitattributes
```

**Please do not** run `npm stage`, `npm publish`, or `npm trust` commands against the real registry, start or approve workflows, or push to the repository.

**Report security problems privately, and not as a public issue,** because the repository is public. Use GitHub's private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability**.

## 5. What is already known

These points are documented and not yet accepted by the maintainer. You need not report them again, unless you think that one is worse than described, or that its description is wrong. **Your opinion on whether each is acceptable for a first release is welcome.**

- **No TUF rollback protection between runs.** The scripts check signatures and expiry dates, but do not notice older metadata that is still valid (plan, section 19.8).
- **Real npm behavior has never been observed** for this project: not staging, approval, or what the registry serves afterwards.
- **The rules of the release process are not enforced.** The gates, the approval session, and the quarantine after an unclear approval depend on the maintainer. No script can detect an approval request that got no answer.
- **`check-assessment.ts` checks only what the file says.** It cannot notice a request that was left out.
- **The pin protects only if the maintainer uses it.** A tampered script could skip its own checks. The commit ids must come from a note outside GitHub.
- **Only the current version of Sigstore's log and P-256 keys are supported.** Anything else fails.
- **Two MDX tests promise more than they check.** Their names say "before parsing", but they would still pass if something were parsed first (`packages/adapters/test/mdx-json.test.ts`, lines 47 and 61).

The full history is in `docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md`, section 19. **I suggest reading the code first and that section afterwards,** so that its conclusions do not steer yours.

## 6. Values to compare

| File | SHA-256 in this repository | Compare with, in `sigstore/root-signing` |
| --- | --- | --- |
| `scripts/provenance/tuf-root.json` | `27aea7e372aa7864065174f0661784fcf8b0e28b1dbfebeada31a0f1fb19167f` | `metadata/root_history/16.root.json` |
| `scripts/provenance/trusted-root.json` | `6494e21ea73fa7ee769f85f57d5a3e6a08725eae1e38c755fc3517c9e6bc0b66` | `targets/trusted_root.json` |

If Sigstore has published a newer `trusted_root.json` since, the second one differs. That is then a finding to report, but no sign of tampering by itself: check the file's history there.

## 7. The report

Please include:

1. **The full commit id** and the tree id of `scripts/` that you reviewed.
2. **What you covered,** by the letters A to F, and what you did not. A partial review is useful if it says so.
3. **How you worked:** reading, running tests, own experiments, and any tools used.
4. **Your findings,** each with file and line, what goes wrong, a concrete example or input, a severity, and whether you confirmed it or suspect it.
5. **Your conclusion on A:** suitable as the pinned verifier; suitable after named changes; or not suitable.
6. **Your relation to the project,** if there is any.

| Severity | Meaning |
| --- | --- |
| Critical | A wrong release passes a check, or the check can be bypassed |
| High | The same, but only under unusual conditions; or the runbook leads to approving something unverified |
| Medium | A protection is weaker than documented, or an important check has no test |
| Low | An unclear message, a wrong comment, or a small gap without a security effect |

"No findings" is a valid result. In that case, please say what you tried.

**What your review decides, and what it does not.** It does not accept the verifier, close a release gate, or authorize a staging or publication. Those decisions stay with the maintainer. If the verifier changes because of your findings, the new commit needs a review of the changes.
