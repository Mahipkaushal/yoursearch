# Basic browser search example

A search page built on `@yoursearch/runtime-browser`, in vanilla TypeScript, with no UI framework and no bundler. It shows the smallest complete setup:

- **An index built by the CLI.** `yoursearch build` turns the six markdown guides in `content/` into a static index in `dist/search/` (see `yoursearch.config.json`).
- **The standalone runtime.** The page imports `app/runtime/client.js`, a copy of the package's `dist/standalone/` folder. The client starts its Web Worker from `worker.js` next to it, and loads its main-thread fallback from the same folder. Every request stays on the page's origin.
- **`tsc` only.** `src/` compiles to `dist/app/` as browser modules. `src/runtime/client.d.ts` re-exports the package's types, so the page is type-checked against the public API while the browser loads the copied file directly.
- **Any static server.** `dist/` is plain files.

## Run

From the repository root (Node.js 22.18 or later, pnpm through Corepack, see [CONTRIBUTING.md](../../CONTRIBUTING.md)):

```sh
pnpm install
pnpm example:basic
```

That builds the workspace and the example, then serves `dist/` at http://127.0.0.1:8080/. To serve it with the strict Content Security Policy the end-to-end tests use, run `node examples/basic/scripts/serve.ts --csp` after a build. Any other static server works as well, for example `python3 -m http.server --directory examples/basic/dist 8080`.

Outside this repository the build is the same three steps: `yoursearch build`, `tsc`, and copying `node_modules/@yoursearch/runtime-browser/dist/standalone/` next to the compiled page.

## What the page does

- **Loads the index on focus.** The client is created with the default `preload: 'none'`, and the page calls `preload()` when the search box gets focus. The status line follows `subscribe()`: loading progress, then whether search runs in a Web Worker or on the main thread (with the fallback reason), and whether the artifacts' SHA-256 hashes were verified. Browsers allow that check only on secure origins (HTTPS or localhost).
- **Searches as you type.** Every keystroke sends a search and a suggestion request. A newer request supersedes the older one, which rejects with `ABORTED`, so the page ignores those errors.
- **Renders text as text.** Titles and snippets come from the index. The page inserts them as text nodes and wraps highlight ranges in `<mark>` elements (`src/highlight.ts`), building every node with the DOM API. Text that looks like markup, such as the title of the "Rendering untrusted text" guide, appears exactly as written. ESLint forbids `innerHTML` and the other HTML-parsing APIs in `src/`.
- **Offers a retry.** If loading fails with a retryable error (for example, the index changed during a deploy), a "Try again" button calls `preload()` again.

## Content Security Policy

The page has no inline scripts or styles, and the runtime never evaluates strings as code, so it runs under this policy (`STRICT_CSP` in `scripts/serve.ts`):

```text
default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'
```

## Tests

- `test/` (Vitest, part of `pnpm test`): highlight splitting, and the static server's path handling and headers.
- `e2e/` (Playwright, part of `pnpm test:e2e`): T-E1 and T-E2 of the M3 plan. The global setup builds the example. The tests serve `dist/` with `scripts/serve.ts` and follow a reader through Chromium, Firefox, and WebKit. Without extra headers (T-E1), and again under the strict policy with zero violations (T-E2), they check that the index loads only on focus and runs on the Worker path, and that search, highlights, and suggestions work. They also check that text resembling markup stays text, that every request stays on the page's origin, and that nothing is logged as an error.
