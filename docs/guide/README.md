# User guide

How to add YourSearch to a site: build a search index from your content with one command, publish it with your static files, and search it in the browser. There is no server to run and no third-party service.

New here? Start with [Getting started](./getting-started.md). It takes less than ten minutes.

## Set up

- [Getting started](./getting-started.md): from an empty folder to a working search dialog.
- [Installation](./installation.md): the packages, and the versions of Node.js, React, and browsers they need.
- [Content sources](./content-sources.md): Markdown, MDX, and JSON, and how files become URLs.
- [Configuration reference](./configuration.md): every key of `yoursearch.config.json`.
- [Command line](./cli.md): `init`, `build`, `validate`, `query`, and `inspect`.

## Search on your pages

- [React components](./react.md): the dialog, the search box, results, and filters.
- [Browser runtime](./browser-runtime.md): the search client without React, with or without a bundler.
- [Styling and theming](./styling.md): colors, dark mode, class names, and no styles at all.

## Go live

- [Hosting and caching](./hosting.md): cache headers, base paths, GitHub Pages, and Content-Security-Policy.
- [Security and public content](./security.md): what an index makes public, and builds you do not trust.
- [Troubleshooting](./troubleshooting.md): error codes and common problems.

## What v0.1 does not do

- **Private content.** An index is a public file. See [Security and public content](./security.md).
- **Phrase search.** Quotation marks are ignored; all words must match, in any order.
- **Languages written without spaces.** Chinese, Japanese, and Thai text is not split into words, so a search finds only whole runs of characters or their beginnings.
- **Very large sites.** The browser loads the whole index before the first search, and a build fails above 25 MiB of index (5 MiB compressed) unless you raise the limit.
- **Other sources.** PDF files and web pages are not read.
- **Other bundlers.** The browser packages are tested with Vite and without a bundler. They are plain ES modules, but webpack, Next.js, and other tools are not tested.
