# examples/documentation

A static React documentation site built from this repository's own documentation, and indexed with YourSearch. It is the dogfooding example of milestone M4 (TECHNICAL_DECISIONS TD-29; plan: [docs/reviews/M4_PLANNING_REVIEW.md](../../docs/reviews/M4_PLANNING_REVIEW.md) section 9).

> **M4 step S8:** content, index, pages, router, and static output. The search dialog joins in step S9.

## Run it

From the repository root:

```sh
pnpm example:documentation
```

This builds the workspace, then the site, and serves `dist/` at <http://127.0.0.1:8080/>. Add `-- --csp` to `node examples/documentation/scripts/serve.ts` for the strict Content-Security-Policy of examples/basic. Any static server that serves `<folder>/index.html` for a folder works too.

## How it is built

`node scripts/build.ts` runs five steps:

1. **`scripts/prepare-content.ts`** copies the six design documents (`docs/*.md`, not `docs/reviews/`) and the seven package READMEs into `content/generated/` (gitignored), byte for byte. The configuration can only read files inside this folder (path confinement), so the documents are copied in rather than referenced.
2. **`yoursearch build`** builds the index from `yoursearch.config.json` into `public/search/`. There are four sources:
   - `docs` and `packages`: Markdown;
   - `guides`: the MDX guides in `content/guides/`;
   - `errors`: the error-code records in `content/reference/errors.json`.
3. **`scripts/build-pages.ts`** turns every document into page data in `public/pages/`. Routes come from the same configuration's URL patterns, so every search result links to a page.
4. **`vite build`** builds the site into `dist/`, with `public/` copied in.
5. **Route shells:** `dist/<route>/index.html` for every page, so deep links work on a static host without rewrite rules.

The site is served at `/`. A base path, and deployment to a host, are M5.

## Rendering: no HTML strings

`build-pages.ts` parses with the same parsers and versions as the Markdown and MDX adapters, and writes a closed set of node types (`src/page-data.ts`). `src/DocPage.tsx` renders them as React elements, never as HTML.

- **Anchors** are github-slugger slugs of the heading text as the Markdown adapter extracts it, in document order. They equal the anchors stored in the index (tested).
- **Links:**
  - a relative link to a prepared file becomes its route, resolved from the file's original location in the repository;
  - absolute links must pass `safeHref` from `@yoursearch/ui/controller`;
  - anything else is shown as text.
- **Fallbacks:** everything that is not supported is dropped or shown as text, and every fallback is a build warning naming the file and line:

  | Construct                                                                          | Shown as                                |
  | ---------------------------------------------------------------------------------- | --------------------------------------- |
  | Raw HTML                                                                           | Its literal text                        |
  | Images                                                                             | Their alt text                          |
  | Footnotes, reference links, definitions                                            | Their literal text                      |
  | Unsafe or unresolvable links                                                       | Their text, without a link              |
  | MDX imports, exports, `{expressions}`                                              | Nothing (as the MDX adapter drops them) |
  | MDX `<Callout title>`                                                              | A note (the one allowlisted component)  |
  | Other MDX components                                                               | Their content                           |
  | `<script>`, `<style>`, `<iframe>`, `<template>`, `<noscript>`, excluded components | Nothing, with their content             |
  | Unknown node types                                                                 | Their text                              |

- **Mermaid diagrams** are shown as code.
- **Today's warnings:** the 12 build warnings are links to `docs/reviews/`, which the site does not include.

## Tests

- **`test/`** (Vitest, part of `pnpm test`; needs `pnpm build`):
  - content preparation (DOC-1);
  - page data on the real content (DOC-2): every indexed document has a page, its title, and every stored heading anchor;
  - the renderer's negative fixtures in `test/fixtures/` (DOC-2N), with expected markup, warnings, and anchors compared with the CLI;
  - the static server and route shells.
- **`e2e/`** (Playwright, part of `pnpm test:e2e`): every page opened directly in Chromium, Firefox, and WebKit; deep links to headings (DOC-9); the router's navigation and focus; the strict CSP.
