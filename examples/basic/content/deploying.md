---
title: Deploying the index
slug: deploying
date: 2026-11-08
tags: [hosting]
---

Upload the index files with the rest of your static site. Any static host works.

## Caching

The manifest is requested with revalidation on every load, while artifact names contain a
content hash. Serve artifacts with long cache lifetimes and the manifest with a short one.

## Integrity

Every artifact is checked against the size and SHA-256 hash recorded in the manifest before
it is used. Browsers allow the hash check only on secure origins such as HTTPS.
