# Third Review of the Release Verifier by an AI Tool of Another Company

*Record for M5 S3, 2026-12-31. The findings were checked by Claude Code, which wrote the scripts, for the maintainer. The complete reports are in files of their own: [part A](./part-a-review-report.md) and [part B](./part-b-review-report.md). Earlier reviews: [first](./M5_S3_AI_REVIEW.md), [second](./M5_S3_AI_REVIEW_2.md).*

| | |
| --- | --- |
| Reviewer | OpenAI ChatGPT, GPT-6, by its own statement. It is no person, and no person has reviewed the verifier |
| Commit | `cf8a2720bec5002f9fc9c1dae7e1d6363ca04277`, the merge of the changes after the second review (PR #10). The full CI tier passed on it (run [52960726559](https://github.com/Mahipkaushal/yoursearch/actions/runs/52960726559), attempt 1) |
| Part A | `scripts/provenance/verify.ts`, all 291 lines, with the files it uses, its callers, and its tests |
| Part B | The changes since `0168d9a`, the scripts that the maintainer runs, and the release tests |
| Method | Reading, and experiments of its own in a clone of the commit. It did not run the test suite, and says so |
| Its conclusion | Part A: **suitable after named changes.** Part B: **not suitable as it is** |

**In short:** the reviewer found no input that makes a check pass for a release that the expected workflow, tag, commit, and run did not sign. This time it read every file in full, `verify.ts` included. We made four small changes, added tests, and left two findings as they are, with reasons. `cf8a272` is not used as the pin, and the changes need a review.

## 1. The findings and what became of them

| # | Finding | Severity in the report | Our check | Outcome |
| --- | --- | --- | --- | --- |
| B1 | `--approved-by` accepts the id of a tree, which is no commit | High | **Right. We rate it low** (section 2) | **Fixed** |
| B2 | A damaged tarball keeps the check from ending | Medium | **Confirmed by running it.** Low: it never passes | **Fixed** |
| B3 | The scripts follow redirects to any address | Medium | **Confirmed by running it.** Low: the answer is still checked | **Fixed** |
| B4 | `verify-staged.ts` speaks of a *pending* staging, but does not look at the status | Medium | **Right about the words** (section 3) | **Changed:** the status is shown, and the texts are corrected |
| B5 | An older version with build metadata, such as `0.0.9+build`, counts as newer | Low | **Right, without an effect:** npm removes build metadata when it publishes | Only the comment in the test was wrong, and is corrected |
| A1 | Two fields of the certificate are not compared | Medium | **Right, but they add no protection** (section 4) | **Not changed** |
| A2 | The signature and the certificate may be lists of numbers instead of text | Low | **Confirmed, without an effect:** the same bytes are verified in the same way | **Not changed** |
| A3 | Some checks of missing fields have no test of their own | Low | **Right.** Without these checks the evidence still fails later, with another message | **Tests added** |

## 2. The changes to the scripts

- **B1:** the verifier that a record names must be a commit. Before, Git also accepted the id of a tree, and so of the release's own files. That needed a forged record on the maintainer's computer, and the maintainer typing that id. **The change does not close more than that:** every commit with the same `release.yml` still passes. Only the maintainer's own note says which commit was reviewed.
- **B2:** an entry of a tarball needs a valid size and must end within the archive, and a tarball may unpack to 64 MiB at most. Anything else is an error.
- **B3:** every request of the scripts now treats a redirect as an error: to npm, GitHub, Sigstore's log, and its trust repository. On 2026-12-31 none of these services redirected the kinds of requests that the scripts make.
- **B4:** section 3.

`provenance/verify.ts`, both trust files, and `release.yml` are unchanged. In `scripts/provenance/`, only `log-entry.ts` and `tuf.ts` changed, by one line each, for B3.

**Each change was tried without its fix:** in copies of the scripts, every fix and every check of A3 was removed once, and the tests failed each time.

## 3. The status of a staging

The scripts and the runbook said that a package has "exactly one pending staged version". They only checked that npm lists exactly one staging.

**What npm really shows:** on 2026-12-29, `npm stage list` gave the status `validating` for the placeholders that had just been staged. npm's documentation of the values is not complete, but it says that the website does not allow an approval while a version is still validating ([npm: Staged publishing](https://docs.npmjs.com/staged-publishing)).

- `verify-staged.ts` now prints npm's word for each package, in the line `on npm`. It draws no conclusion from it, as `verify-partial.ts` does not either.
- The approval record does not contain it, because the status may change between two checks whose records have to be equal.
- The runbook tells the maintainer not to go on to an approval while a package says `validating`.
- **Still unknown:** the other values, and what `npm stage approve` does with a version that is still validating.

## 4. Why two findings are not changed

**A1, the two fields of the certificate.** `verifyIdentity()` does not compare the visibility of the repository (extension 22) or the subject of GitHub's token (extension 24).

- The visibility says nothing about who built a release.
- The subject repeats the repository and the environment, which are compared already: the repository by name and by id, the environment by name. All of these fields come from the same signed token of GitHub, so nobody can change one of them alone without a signing key of GitHub or Sigstore.
- **A comparison could reject the genuine release.** Since 2026-07-15, new repositories have another form of the subject, with ids in it ([GitHub: OpenID Connect reference](https://docs.github.com/en/actions/reference/security/oidc)). This repository was created on 2026-12-03. The exact text was never seen for this project, and the report assumes the older form in its example.

The comment "Check every identity claim" in `verify.ts` promises too much because of these two. It stays, so that the file remains exactly the one that was reviewed.

**A2, lists instead of text.** The signature and the certificate go through every check in both forms. A change would add nothing to what is proven.

Both are on the list for after the first release.

## 5. The maintainer's rule for further findings

**Decided on 2026-12-31:** the changes of this record get one more short review. After that, **only a finding that lets a wrong release pass blocks the first release.** Every other finding is recorded, and is dealt with after it.

The rule does not remove the need for a review: if a script of the verifier changes for any reason, the change still needs one.

## 6. Limits of this review

- It did not run the test suite. The CI runs did, on three systems, but that is no independent result.
- Its table of the checks in `verify.ts` leaves out line 81, which rejects a missing field. The report names the test for it elsewhere.
- How npm answers for a release of this project has still not been observed.
- The author of the scripts judged the severity of the findings. The reports are complete, so that anyone can judge again.

## 7. What is needed next

1. The changes are committed and merged, and the full CI tier passes on that commit.
2. An AI tool of another company reviews the changes since `cf8a272`.
3. The maintainer decides on the verifier commit and on the rest of U-15. This record decides none of that, and authorizes nothing on npm.
