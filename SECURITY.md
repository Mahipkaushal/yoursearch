# Security policy

## Supported versions

YourSearch is in early development and has no published releases yet. Until the first release, security fixes are made on the `main` branch. After it, the latest `0.1.x` version is supported.

## Verifying a release

No version is published yet. From the first release on, all packages are built and published by this repository's `release.yml` workflow, with npm provenance:

- The package page on npmjs.com shows the source commit and the workflow under "Provenance". They must be `Mahipkaushal/yoursearch` and `.github/workflows/release.yml`.
- `npm audit signatures` checks the registry signatures and the provenance attestations of your installed packages. It does **not** report a package whose provenance is missing, so check the package page too.

A version of a YourSearch package without provenance is a reason to report a vulnerability.

## Reporting a vulnerability

Please **do not open a public issue** for a suspected vulnerability. Report it privately through GitHub's private vulnerability reporting for this repository (Security tab -> "Report a vulnerability").

Include what you can of: the affected component, a description of the issue and its impact, steps or a proof of concept to reproduce it, and any suggested fix. You can expect an acknowledgement within a few days. The fix and its disclosure are coordinated with you.

## Scope

The threat model and safeguards are described in [docs/SECURITY_AND_PERFORMANCE.md](docs/SECURITY_AND_PERFORMANCE.md). Two points that are by design and not vulnerabilities:

- **Static indexes are public.** Anything indexed or stored in a static index can be downloaded by anyone who can reach the site.
- **Configuration files written in TypeScript or JavaScript run as code.** Don't build untrusted pull requests in CI jobs that have privileged credentials.
