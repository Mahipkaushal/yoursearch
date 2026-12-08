# YourSearch

A self-hosted, static-first search engine for developer content: documentation sites, portfolios, blogs, and technical knowledge bases. Build a search index from your own content at build time and search it in the browser, with no database, external API, or paid service.

> **Status: early development (milestone M1).** Only the search core (`@yoursearch/core`) exists so far. Content adapters, the CLI, the browser runtime, and the UI come in later milestones. Nothing is published to npm yet.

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
examples/            m1-playground: an interactive terminal prompt for trying the core
fixtures/            shared test corpora (golden relevance corpus, facet oracle corpus)
benchmarks/          core algorithm benchmarks and their results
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
```

## License

[MIT](LICENSE)
