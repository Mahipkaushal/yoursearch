# Cross-Check of the Provenance Scripts with Sigstore's Library

*Record for M5 S3. Done on 2026-12-30 by Claude Code, on Windows 11 with Node.js 24.23.0. It is no independent review: Claude Code also wrote the scripts that it checks.*

**Question:** do `scripts/provenance/*` reach the same results as Sigstore's own code, on real packages and on changed or forged evidence?

**Answer:** yes, for everything that is signed or proven. No changed or forged evidence was accepted by the project's scripts and refused by Sigstore's library for a security reason. The scripts are stricter in many cases, and more tolerant in three that have no effect on what is verified (section 3). Nothing in the scripts was changed.

## 1. What was compared

| | |
| --- | --- |
| The project's scripts | `scripts/provenance/`, git tree `bc5d678fc0d47ef65a3449ba500696820dcefd68`: the same files as at `a694965c2761166115e3791e21728d0479786a2f` |
| Sigstore's library | `sigstore` 5.0.3 from npm, with `@sigstore/verify` 4.1.5, `@sigstore/bundle` 5.0.1, `@sigstore/tuf` 5.0.2, and `@sigstore/core` 4.0.2, installed outside the repository |

Sigstore's command-line tool `cosign` was the first choice. Windows Smart App Control blocked it on this computer, and that was not worked around.

The library does not compare the digest of the tarball or the name of the package with the signed statement; npm's client does that itself. For the comparison, a short step of our own did it on the library's side. It also checked that no deployment environment is named when none is expected, which the library cannot express. The library was given the same expected identity: the workflow, the issuer, and the claims 8 to 21 and 23 of the certificate.

## 2. Results

| Test | Result |
| --- | --- |
| Trust files | The library's TUF client started from the root in its own package and fetched the trust file. Both that root (version 16) and the trust file are byte for byte the ones pinned here |
| 69 real packages from npm | 61 accepted by both, from the bundle and from the log's own answer. The other eight are explained below |
| Those 61, each with one wrong expected value: identity, package, or digest (822 cases) | 821 rejected by both. In the other case the "wrong" value was by chance the right one (an event), and both accepted it |
| Those 61, with changed evidence (15,109 cases): flipped bits, cut or longer values, other numbers, removed or added parts, parts of another package | 13,133 rejected by both, 3 accepted by both, 1,848 accepted only by the library, 125 accepted only by the scripts (section 3) |
| One changed character at every position of the checkpoint text, in 3 packages (4,576 cases) | Differences only in how the signature line is written, mostly at its end (section 3). What is signed was never accepted when changed |
| 141 forgeries by a test Sigstore that both sides were told to trust, each as a bundle and as a log answer | None accepted only by the scripts |
| 2,322 certificates with random content, correctly signed by that test Sigstore, and 270 with chosen extra extensions | Some accepted only by the scripts, all for malformed extensions (section 3) |
| 40,000 log inclusion proofs, valid and damaged | The same answer every time |
| 68 cases for the TUF update: real files with damage, and a small repository with its own keys | 67 the same. The scripts are stricter in the other one: a key that is listed under two ids counts once |

**The eight packages that are not among the 61:**

- `@swc/core` 1.16.32, `drizzle-orm` 0.45.4, `magic-string` 1.5.4, `semver` 7.8.6, and `unplugin` 3.8.0 were signed by another workflow than the one that started the run. Both sides reject that when one single workflow is expected, as in this project's releases. Their signatures are valid.
- `semver` 7.6.0 and `vite` 5.0.0 have log entries of the older kind `intoto`. The scripts refuse that kind on purpose. The library accepts their signatures.
- `sigstore` 1.0.0 names no run of GitHub in its certificate, so there was no expected release to compare.

**Where the expected values came from.** The digest was computed from the downloaded tarball. For 46 of the 61 packages, the repository, both ids, the workflow, the commit, the event, and the attempt came from GitHub's API. For the other 15 they came from the certificate, because GitHub's hourly limit was reached or the run was not available. The ref and the environment always came from the certificate; where GitHub's answer was available, its branch or tag name agreed with the ref. The id of the run came from the evidence in every case.

## 3. Where the two differ

**The scripts are stricter.** Accepted by the library, rejected by the scripts:

- the root hash or the tree size of the inclusion proof differs from the signed checkpoint. The library ignores both fields and uses the checkpoint, so this is no fault of it;
- the log's signed timestamp is missing, and the bundle has a timestamp of Sigstore's timestamp authority instead;
- a certificate has several names, or a name that is not one URI, or a date that does not exist;
- the log entry holds two certificates, or its hash is named or written in another way;
- the checkpoint has another origin line or a shortened signer name, or the authorities are listed in the wrong order.

**The scripts are more tolerant.** Accepted by the scripts, rejected by the library:

| What | Why it has no effect |
| --- | --- |
| The labels `mediaType` and `kindVersion` of a bundle | They are not signed. The scripts read the kind and version from the logged entry itself |
| The end of the checkpoint's signature line, for example without its line break | The signature is still verified, over the same text |
| Malformed `subjectKeyIdentifier` or `basicConstraints` extensions in a signing certificate, for example the value "true" written as `01` instead of `ff` | The scripts do not use the first one there. In the second case, a signing certificate that wrongly says it is an authority would not be refused for that. Only Sigstore's own authority could issue such a certificate, and its identity is still checked |

**A known limit.** Sigstore also runs a newer log, `log2025-1.rekor.sigstore.dev`, with Ed25519 keys. The scripts do not support it. If npm starts to use it, the check rejects a genuine release; it does not accept a wrong one. All 61 packages use the log that is supported. 18 of them, all signed since October 2026, also carry a timestamp of the timestamp authority. The scripts do not read it and do not need it.

## 4. What this does not show

- It covers `scripts/provenance/` only. `verify-staged.ts`, `verify-published.ts`, `verify-partial.ts`, the records, the calls to npm and Git, `check-assessment.ts`, and the runbook were not part of it.
- Both sides use Node.js for the cryptography, so they would share an error in it.
- The comparison was written by the author of the scripts. An error in it, or a case that it does not contain, could hide a difference.
- It says nothing about packages of this project, or about what npm does with a staged version (U-14, U-16).
- The comparison of the trust files does not replace the maintainer's own comparison, which U-15 asks for.

The programs of the comparison are not in the repository. The numbers above can therefore not be reproduced from it.
