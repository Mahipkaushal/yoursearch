# yoursearch

The YourSearch command-line interface.

> Not published yet. From this repository: `pnpm build`, then `node packages/cli/dist/bin.js <command>`.

| Command                                                         | Purpose                                                                                          |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `yoursearch init [--format json\|ts]`                           | Write a starter configuration (JSON by default), detecting Markdown and MDX folders              |
| `yoursearch build [--strict]`                                   | Build and publish the static index; print the publication summary                                |
| `yoursearch validate`                                           | Run the whole pipeline in memory and report diagnostics; write nothing                           |
| `yoursearch query "<text>" [--explain] [--json]`                | Search the built index; `--explain` shows ranking factors, field matches, and heading candidates |
| `yoursearch inspect [--publication] [--format table\|md\|json]` | Index statistics and sizes, or the full publication report                                       |

Exit codes: 0 success, 1 build or validation failure, 2 usage or configuration error.

**Configuration trust.** `yoursearch.config.json` never runs code. A code configuration (`yoursearch.config.ts` and similar), which you need to register custom adapters, is loaded only with `--allow-code-config`. It runs with the full permissions of this process and is not sandboxed, and the CLI prints a warning before executing it. Never build untrusted pull requests with a code configuration in a CI job that has secrets.

**Content exposure.** Everything a build publishes can be downloaded by anyone who can reach the site. Review it with `yoursearch inspect --publication --format md`.
