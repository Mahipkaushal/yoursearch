# YourSearch

A self-hosted, static-first search engine for developer content: documentation sites, portfolios, blogs, and technical knowledge bases. Build a search index from your own content at build time and search it in the browser, with no database, external API, or paid service.

> **Status: early development.** Milestones M2 and M3 are accepted (M3 is not merged yet). The search core, configuration, the Markdown, MDX, and JSON adapters, the build pipeline, the `yoursearch` CLI, the browser runtime (`@yoursearch/runtime-browser`), and a basic browser example exist. The UI comes in a later milestone. Nothing is published to npm yet.

## Documentation

| Document                                                     | Contents                                                |
| ------------------------------------------------------------ | ------------------------------------------------------- |
| [Product vision](docs/PRODUCT_VISION.md)                     | Goals, audience, non-goals, v0.1 success criteria       |
| [Architecture](docs/ARCHITECTURE.md)                         | Packages, index format, query pipeline, execution modes |
| [Technical decisions](docs/TECHNICAL_DECISIONS.md)           | Stack choices and their trade-offs                      |
| [Content model](docs/CONTENT_MODEL.md)                       | `SearchDocument`, document lifecycle, adapters          |
| [Security and performance](docs/SECURITY_AND_PERFORMANCE.md) | Threats, safeguards, limits, benchmark strategy         |
| [Implementation roadmap](docs/IMPLEMENTATION_ROADMAP.md)     | Milestones, release boundaries, open questions          |

## Repository layout

```text
packages/core/       @yoursearch/core: analyzer, index build/open, query pipeline (M1)
packages/config/     @yoursearch/config: config schema, defineConfig, loader (M2)
packages/adapters/   @yoursearch/adapters: markdown, mdx, json adapters (M2)
packages/indexing/   @yoursearch/indexing: build pipeline, atomic publication, reports (M2)
packages/cli/        yoursearch: init, build, validate, query, inspect (M2)
packages/runtime-browser/  @yoursearch/runtime-browser: browser loader, Worker, fallback (M3)
examples/            m1-playground: an interactive terminal prompt for trying the core;
                     basic: a vanilla TypeScript search page on the browser runtime (M3)
fixtures/            test corpora and fixture projects (mixed sources, adversarial inputs)
benchmarks/          core algorithm and browser smoke benchmarks, and their results
scripts/             dependency-boundary and determinism checks
docs/                architecture documents
```

## Development

Requirements: Node.js 22.18 or later, and pnpm (the version is pinned in `package.json`). See [CONTRIBUTING.md](CONTRIBUTING.md).

```sh
pnpm install
pnpm run verify      # format check, lint, typecheck, dependency boundaries, tests
pnpm bench:core      # core algorithm benchmarks (1k, 10k, 50k documents)
pnpm playground      # interactive search prompt over a sample corpus (examples/m1-playground)
pnpm example:basic   # build and serve the browser search page (examples/basic)
```

## Using the CLI (from this repository)

```sh
pnpm build
node packages/cli/dist/bin.js init            # writes yoursearch.config.json
node packages/cli/dist/bin.js build           # writes the static index to outDir
node packages/cli/dist/bin.js query "install" --explain
node packages/cli/dist/bin.js inspect --publication
```

`yoursearch.config.json` is data and never runs code. A `yoursearch.config.ts` (needed for custom adapters) is loaded only with `--allow-code-config`, because it executes with the full permissions of the CLI process. Everything a build publishes can be downloaded by anyone who can reach the site. `inspect --publication` lists exactly what that is.

## License

[MIT](LICENSE)
