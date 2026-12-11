---
title: Content Security Policy
slug: content-security-policy
date: 2026-11-10
tags: [security, runtime]
---

The runtime never evaluates strings as code, so it runs under a strict policy without
unsafe-eval or unsafe-inline.

## A strict policy

Allow scripts, workers, and connections from your own origin only. This example page is
served with such a policy in its end-to-end tests.
