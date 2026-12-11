---
title: Getting started
slug: getting-started
date: 2026-11-02
tags: [setup]
---

YourSearch builds a static search index from your content and searches it in the browser.
There is no search server: the index is a set of files next to your pages.

## Build an index

Describe your content sources in `yoursearch.config.json`, then run `yoursearch build`.
The command writes a manifest and a few artifact files to the output directory.

## Search in the browser

Load the browser runtime, point it at the manifest URL, and call `search()` with the text
the reader typed. The index loads on first use and stays in memory for later queries.
