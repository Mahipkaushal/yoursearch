# yoursearch

The YourSearch command-line interface: build a static, self-hosted search index from Markdown, MDX, and JSON content, then query and inspect it.

## Install

```sh
npm install --save-dev yoursearch
```

Requires Node.js 22.18 or later. The CLI installs the build-time packages it needs (`@yoursearch/config`, `@yoursearch/adapters`, `@yoursearch/indexing`, `@yoursearch/core`). To search the published index in a browser, add [`@yoursearch/runtime-browser`](https://github.com/Mahipkaushal/yoursearch/tree/main/packages/runtime-browser#readme), and optionally [`@yoursearch/ui`](https://github.com/Mahipkaushal/yoursearch/tree/main/packages/ui#readme).

## Quick start

```sh
npx yoursearch init     # writes yoursearch.config.json, detecting Markdown and MDX folders
npx yoursearch build    # builds and publishes the index (default outDir: public/yoursearch)
npx yoursearch query "install"
```

The [getting started guide](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/guide/getting-started.md) goes on from here to a search dialog on a page. The generated `yoursearch.config.json` points `"$schema"` to the JSON Schema shipped in this package (`node_modules/yoursearch/schema/yoursearch.config.schema.json`, also exported as `yoursearch/schema.json`), so editors offer completion and validation.

## Commands

Every option is in the [command line guide](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/guide/cli.md), and every configuration key in the [configuration reference](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/guide/configuration.md).

| Command                                                         | Purpose                                                                                          |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `yoursearch init [--format json\|ts]`                           | Write a starter configuration (JSON by default), detecting Markdown and MDX folders              |
| `yoursearch build [--strict]`                                   | Build and publish the static index; print the publication summary                                |
| `yoursearch validate`                                           | Run the whole pipeline in memory and report diagnostics; write nothing                           |
| `yoursearch query "<text>" [--explain] [--json]`                | Search the built index; `--explain` shows ranking factors, field matches, and heading candidates |
| `yoursearch inspect [--publication] [--format table\|md\|json]` | Index statistics and sizes, or the full publication report                                       |

Exit codes: 0 success, 1 build or validation failure, 2 usage or configuration error.

**Configuration trust.** `yoursearch.config.json` never runs code. A code configuration (`yoursearch.config.ts` and similar), which you need to register custom adapters, is loaded only with `--allow-code-config`. It runs with the full permissions of this process and is not sandboxed, and the CLI prints a warning before executing it. Never build untrusted pull requests with a code configuration in a CI job that has secrets.

**Content exposure.** Everything a build publishes can be downloaded by anyone who can reach the site. Review it with `yoursearch inspect --publication --format md`. See [Security and public content](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/guide/security.md).

**Limits.** Files, records, and parsing work are bounded per document; documents over a limit are reported, not indexed. See the [content model](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/CONTENT_MODEL.md) and [security and performance](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/SECURITY_AND_PERFORMANCE.md).

## License

MIT. Source and issues: [github.com/Mahipkaushal/yoursearch](https://github.com/Mahipkaushal/yoursearch).
