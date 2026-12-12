---
title: Rendering <b>untrusted</b> text
slug: rendering-untrusted-text
date: 2026-11-12
tags: [security]
---

Titles and snippets come from your content, so a page should insert them as text, never as
markup. Text such as `<img src=x onerror=alert(1)>` must appear exactly as written.

## Highlights as text nodes

Highlight ranges are character offsets. This example splits the text at those offsets and
wraps the matches in mark elements, building every node with the DOM API.
