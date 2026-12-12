---
title: Searching in a Web Worker
slug: web-worker
date: 2026-11-06
tags: [runtime]
---

The browser runtime downloads, verifies, and searches the index in a Web Worker, so typing
stays responsive while a large index loads.

## Main-thread fallback

When a page cannot start the Worker, for example because its Content Security Policy forbids
workers, the runtime loads the same code on the main thread and reports the reason.

## Latest wins

A new query supersedes the previous one. A superseded query is rejected as aborted instead
of delaying the next keystroke.
