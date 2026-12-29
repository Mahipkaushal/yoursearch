# examples/documentation

The documentation site of YourSearch: the [user guide](../../docs/guide/README.md), the design documents, and the package READMEs of this repository, rendered with React and searched with YourSearch. It began as the dogfooding example of milestone M4 (TECHNICAL_DECISIONS TD-29; plan: [docs/reviews/M4_PLANNING_REVIEW.md](../../docs/reviews/M4_PLANNING_REVIEW.md) section 9), and M5 publishes it on GitHub Pages (TD-31).

## Run it

From the repository root:

```sh
pnpm example:documentation
```

This builds the workspace, then the site, and serves `dist/` at <http://127.0.0.1:8080/>. Any static server that serves `<folder>/index.html` for a folder works too.

`node examples/documentation/scripts/serve.ts` takes two options:

- `--csp` sends the strict Content-Security-Policy of examples/basic with every response.
- `--faults` turns on the development fault switch. Open any page with `?fault=index-404`, and the next request for the search index answers 404, once: search shows its error and a "Try again" button, and the retry works. It exists for the tests and the manual accessibility checklist; never use it for a real site.

## Search

`src/search.tsx` and `src/App.tsx` use public APIs only: `createSearchClient` from `@yoursearch/runtime-browser`, and `@yoursearch/ui/react`.

- **Opening:** the header's search button, or Ctrl+K (Cmd+K on macOS) from anywhere. The client is created once with `useSearchClient`, and loads nothing until the button gets focus or the pointer.
- **Filters:** by type (guide, design document, package, error code, about this site) and by the package of an error code.
- **Choosing a result** opens its page through the site's router (no reload) and moves focus to the result's heading. Ctrl or Cmd opens it in a new tab.
- **Footer:** says where search runs once the index is loaded (in a Web Worker, or on the main thread after a fallback).

### Styling

The site is styled with **Tailwind CSS 4** and its **typography** plugin (`prose`, for the rendered documents). `src/site.css` is the one stylesheet:

- Tailwind compiles it, with the classes it finds in `src/`, into one static file at build time. The strict CSP needs no exception: there are no inline styles.
- It sets the layer order `theme, base, yoursearch, components, utilities`. Tailwind's reset (`base`) comes before the search components' layers, so the components keep their own button and input styles. To use `@yoursearch/ui/styles.css` with Tailwind on your own site, declare the same order before importing either.
- The site's colors are `--site-*` variables, light and dark, exposed to Tailwind as theme colors (`text-fg`, `bg-surface`, `border-line`, `text-accent`).

### Custom styling of the search components

`@yoursearch/ui/styles.css` is the base; `src/theme.css` shows the three ways to change it:

1. **Tokens:** a brand color, a larger radius, a wider dialog, and a softer shadow, for light and dark. The rules are unlayered, so they win over the package's layers.
2. **Class hooks:** `.ys-result-heading`, and the header's wide search button with an icon (`.ys-dialog-trigger`). Unlayered rules beat the package's theme even in its hover, focus, and selected-option rules, so these set size and shape only, never a color.
3. **`renderResult`:** each result shows its type as a badge, and an error code its package, as details beside the title (the option is named by its title; the details describe it).

The **Theme** choice in the header (System, Light, Dark) sets `data-ys-theme` on the root element. The package's tokens and the site's own colors both follow it, and the choice is kept in `localStorage`.

## How it is built

`node scripts/build.ts` runs six steps:

1. **`scripts/prepare-content.ts`** copies the user guide (`docs/guide/`), the six design documents (`docs/*.md`, not `docs/reviews/`), and the seven package READMEs into `content/generated/` (gitignored), byte for byte. The configuration can only read files inside this folder (path confinement), so the documents are copied in rather than referenced.
2. **`yoursearch build`** builds the index from `yoursearch.config.json` into `public/search/`. There are five sources:
   - `guide`, `docs`, and `packages`: Markdown;
   - `errors`: the error-code records in `content/reference/errors.json`;
   - `about`: the MDX page in `content/about/`.
3. **`scripts/build-pages.ts`** turns every document into page data in `public/pages/`. Routes come from the same configuration's URL patterns, so every search result links to a page.
4. **`scripts/render-diagrams.ts`** draws the Mermaid diagrams into SVG images in `public/diagrams/` (see Diagrams below).
5. **`vite build`** builds the site into `dist/`, with `public/` copied in.
6. **Route shells:** `dist/<route>/index.html` for every page, so deep links work on a static host without rewrite rules, and `dist/404.html` for every other path.

### A base path, and GitHub Pages

Without settings, the site is built for `/`. The environment variable `DOCS_BASE` names a folder to serve it below, without slashes. `DOCS_BASE=yoursearch` builds it for `https://<host>/yoursearch/`, into `dist-pages/yoursearch/`; with the same variable, `scripts/serve.ts` serves it at that path.

- **Routes, page data, and the index never contain the base** (`src/base.ts`). It is added where the browser gets a URL: links, requests, and images. So one index works at any address.
- **The strict Content-Security-Policy is in every built page,** as a `<meta>` element (`vite.config.ts`), because GitHub Pages sends no headers of the site's own. It cannot contain `frame-ancestors`.
- **`.github/workflows/pages.yml`** builds and deploys the site. It is started by hand, from `main`.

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

- **Mermaid diagrams** become images (next section).
- **Today's warnings:** all build warnings are links to `docs/reviews/`, which the site does not include.

## Diagrams

The repository's documents contain Mermaid diagrams (flowcharts, state diagrams, and a sequence diagram). The site shows them as diagrams, drawn **at build time**:

- **Why not in the page:** Mermaid in the browser inserts its SVG as an HTML string and needs inline styles, which this site's rules (no HTML strings) and the strict CSP forbid.
- **How:** `scripts/render-diagrams.ts` loads Mermaid's browser build into a blank page of Playwright's headless Chromium and draws each diagram twice, with the site's light and dark colors. The images go to `public/diagrams/` (gitignored), cached by a hash of the source and the settings, so a rebuild draws only new or changed diagrams.
- **On the page:** the image of the current scheme, as an `<img>`: an image is its own document, so its styles apply, its scripts never run, and the page needs only `img-src 'self'`. The Mermaid source is in a disclosure below it, as the text alternative.
- **Reading help:** zoom out, zoom in, and fit to width above each diagram; a wide diagram keeps its size and scrolls sideways. The full-screen button, or a click on the diagram, opens it in a dialog over the page, fitted to the screen, with the same zoom controls.
- **Without Chromium** (`pnpm exec playwright install chromium`), the build warns and the diagrams that are not cached yet stay code blocks. A diagram Mermaid cannot parse stays code too, with a warning naming its file.

## Tests

- **`test/`** (Vitest, part of `pnpm test`; needs `pnpm build`):
  - content preparation (DOC-1);
  - page data on the real content (DOC-2): every indexed document has a page, its title, and every stored heading anchor;
  - the renderer's negative fixtures in `test/fixtures/` (DOC-2N), with expected markup, warnings, and anchors compared with the CLI;
  - the static server, route shells, and the base path.
- **`e2e/`** (Playwright, part of `pnpm test:e2e`), in Chromium, Firefox, and WebKit. It runs twice: on the build for `/`, and on the build for `/yoursearch/` (`playwright.pages.config.ts`):
  - `site.spec.ts`: every page opened directly; deep links to headings (DOC-9); the router's navigation and focus; the strict CSP.
  - `diagrams.spec.ts`: every diagram of the architecture document as an image of the current scheme, with its source; zoom and fit; full screen by keyboard and by click, with focus returned; the strict CSP.
  - `search.spec.ts`:
    - the journey: shortcut, type, filter, ArrowDown, Enter, then focus on the result's heading, also for a result on the page already shown (DOC-3);
    - every heading anchor in the index exists on its page (DOC-4, Chromium only: it checks content);
    - Markdown, MDX, and JSON results, and the type and package filters (DOC-5);
    - the strict CSP with zero violations, the Worker path, and same-origin requests only (DOC-6);
    - the retry flow with the fault switch (DOC-7);
    - axe on the home page, a document page, and the open dialog, in light and dark, and the theme choice (DOC-8).

Automated checks are not proof of accessibility. The manual screen-reader checklist of the M4 plan (section 8.6) is deferred, not a release prerequisite (TECHNICAL_DECISIONS TD-30); it stays for a later pass.
