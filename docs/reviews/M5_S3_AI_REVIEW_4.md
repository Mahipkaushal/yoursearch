# Fourth Review of the Release Verifier by an AI Tool of Another Company

*Record for M5 S3, 2027-01-01. The findings were checked by Claude Code, which wrote the scripts, for the maintainer. The [complete report](./part-c-review-report.md) is a file of its own. Earlier reviews: [first](./M5_S3_AI_REVIEW.md), [second](./M5_S3_AI_REVIEW_2.md), [third](./M5_S3_AI_REVIEW_3.md).*

| | |
| --- | --- |
| Reviewer | OpenAI ChatGPT, GPT-6, by its own statement. It is no person, and no person has reviewed the verifier |
| Commit | `5d5df0994a6a35699e9f056867c4f5b510a6ce64`, the merge of the changes after the third review (PR #11). The full CI tier passed on it (run [53034238049](https://github.com/Mahipkaushal/yoursearch/actions/runs/53034238049), attempt 1) |
| Subject | The changes since `cf8a272`, which the third review covered, and their effects |
| Method | Reading, and experiments of its own in a clone of the commit |
| Its conclusion | **Suitable after named changes** |

**In short:** the reviewer found no way in which the changes let a wrong release pass. By the maintainer's rule of 2026-12-31, none of its findings blocks the first release. While checking them we found one more weakness ourselves (section 2). It is met with a rule in the runbook. **No script was changed.**

## 1. The findings and what became of them

| # | Finding | Severity in the report | Can a wrong release pass? | Our check | Outcome |
| --- | --- | --- | --- | --- | --- |
| F-01 | The size of a downloaded tarball is not limited before it is read, only its unpacked size | Medium | No | **Confirmed by running it.** It can use up memory. `verify-published.ts` reads its download in the same way, which the report does not say | **After the first release** |
| F-02 | The runbook names only `validating` as a status that stops the maintainer | Medium | No | **Right.** A word such as `failed` has to stop the maintainer too | **Runbook changed** (section 3) |
| F-03 | The printed status can contain characters that reorder the text on the screen | Low | No | **Confirmed by running it.** Some control characters get through as well, such as U+009B | **After the first release;** the new rule of section 3 covers it until then |

The report also asks for a test with a tarball that npm or pnpm really packed. That test exists: `check-packages.ts` reads the seven packed tarballs with the same function in every CI run.

## 2. A weakness that the report does not name

**Messages about problems print npm's values as they are.** `verify-staged.ts` does so with the fields of a staging that are not the expected ones, and `verify-published.ts` with `latest`, with newer versions, and with stagings that are left. A hostile answer can contain control characters there that clear the screen, show a false message of a pass, and hide what follows. We confirmed that such characters reach the messages.

**The check itself is not deceived:** it still ends with exit code 1. What that means for the maintainer:

- **Before the approval:** no approval record is written. The authorization and the approval session need that record, so a false message alone leads to no approval.
- **After the approval:** `verify-published.ts` writes no record, and the runbook did not say that the exit code decides. Somebody who trusts the screen could have taken a failed check for a passed one.

It needs control over what npm answers. The maintainer's rule speaks of a wrong release that passes. Here the check fails, but its display can claim otherwise, so this was put to the maintainer, who chose the change of the runbook.

## 3. The changes to the runbook

1. **The exit code decides.** The output of the four verifier scripts goes into a file, and only exit code 0 is a pass. The file is read in an editor, which does not act on control characters (`RELEASING.md`, "Running a check and reading its result"). The commands were tried in Git Bash and in Windows PowerShell 5.1, with a program that prints such characters.
2. **Only a known status allows an approval.** `validating` means to wait. Any other word, and a missing one, means to stop until its meaning is known from npm and recorded in TD-31.

Both are rules for the maintainer. No script enforces them.

## 4. The list for after the first release

| From | What |
| --- | --- |
| Third review, A1 | The comment in `verify.ts` that promises every claim; the two fields of the certificate that are not compared |
| Third review, A2 | The signature and the certificate as lists of numbers |
| F-01 | A limit for the size of a download, in both scripts |
| F-03, and section 2 | Escape control characters and direction marks in everything that is printed from outside |

Each one changes the verifier, so the changed commit needs a review before it becomes the pin.

## 5. Limits of this review

- It did not run the test suite, because it could not install the packages. Its Node.js was 22.16.0; the scripts ask for 22.18 or later.
- It examined every change, but not every unchanged line of the seven changed scripts. Earlier reviews read each of these files in full (section 6).
- It does not judge the reasons for leaving A1 and A2 as they are.
- How npm answers for a release of this project has still not been observed.
- The author of the scripts judged the findings. The report is complete, so that anyone can judge again.

## 6. The verifier commit

**The maintainer confirmed `5d5df09` as the verifier commit on 2027-01-01.** That is decision 1 of U-15. The release plan, section 19.10, says what a commit needs for it:

| Condition | State on 2027-01-01 |
| --- | --- |
| The changes were reviewed by an AI tool of another company | Yes. Together, by their own statements, the reviews read every file of the verifier in full, and every difference since: the second one `tuf.ts` and `main-module.ts` at `0168d9a`, the third one `verify.ts` and the other scripts at `cf8a272`, and this one the changes up to `5d5df09` |
| The full CI tier passed on exactly this commit | Yes, run [53034238049](https://github.com/Mahipkaushal/yoursearch/actions/runs/53034238049), attempt 1 |
| In a new clone without dependencies, the four scripts accept it as their pin, and refuse another commit and the release commit | Yes, tried with all four by Claude Code. There is no release yet, so each accepted run ended at the missing input file, after the check of the pin |
| Its trust files are still Sigstore's current ones | Yes. Both have the SHA-256 values of `sigstore/root-signing` on this day, and root version 16 is the newest there. Compared by Claude Code; the maintainer's own comparison belongs to decision 2 of U-15 |
| The maintainer confirms it | Yes, 2027-01-01 |

The changes of this record are in documents only, so they do not affect `5d5df09`.

## 7. What is needed next

1. The maintainer keeps the full id in a note outside GitHub. That note is the pin.
2. The maintainer decides on the rest of U-15: the trust files and the pinning procedure, the first staging, and the remaining limits.

Until then the commit may be used for the first staging, and not for an approval. This record authorizes nothing on npm.
