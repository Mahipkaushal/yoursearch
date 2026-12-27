# Command line

```sh
npx yoursearch <command> [options]
```

Run it in the folder of `yoursearch.config.json`, or name the file with `--config`.

| Command                  | What it does                                               |
| ------------------------ | ---------------------------------------------------------- |
| [`init`](#init)          | Write a first configuration                                |
| [`build`](#build)        | Build the index and write it to `outDir`                   |
| [`validate`](#validate)  | The same checks as `build`, without writing anything       |
| [`query`](#query)        | Search the built index in the terminal                     |
| [`inspect`](#inspect)    | Show the size of the index, or everything it makes public  |

For all commands except `init`:

- **`-c`, `--config <file>`**: the configuration file.
- **`--allow-code-config`**: allow a TypeScript or JavaScript configuration, which [runs as a program](./configuration.md#a-configuration-in-typescript).

`--help` lists everything, and `--version` prints the version.

## init

Looks for Markdown and MDX files in `docs`, `content`, `src/content`, `posts`, and `blog`, and writes `yoursearch.config.json` for what it finds. Then set `url` for each source, so that results link to the [right pages](./content-sources.md#urls).

- **`--format ts`**: write a TypeScript configuration instead.
- **`--force`**: replace an existing configuration.

## build

Reads the content, builds the index, checks it by searching it, and only then replaces the old one. If anything fails, the old index stays as it was. Problems are reported with their file and line.

- **`--strict`**: treat every warning as an error. Good for CI.
- **`-v`, `--verbose`**: also show notes that are neither errors nor warnings.
- **`--allow-unsafe-limits`** and **`--allow-http`**: confirm two risky settings. See [limits](./configuration.md#limits) and [site](./configuration.md#site).

The same content and settings always give the same files, on every operating system.

The build also writes `.yoursearch/build-report.json`. Do not publish that folder or commit it.

## validate

Use it in a pull request to check content without building. It takes the options of `build`.

## query

```sh
npx yoursearch query "dark mode" --filter type=doc --limit 5
```

- **`--explain`**: show how each score came about: the words that matched, in which field, and the boosts.
- **`--filter field=value`**: narrow the results. Repeat it for several values: values of one field are alternatives, different fields must all match.
- **`--limit <n>`** and **`--offset <n>`**: page through the results.
- **`--json`**: print the whole response, as the browser gets it.
- **`--index <dir>`**: search an index in another folder.

No results is not an error: the exit code is still 0.

## inspect

Shows the number of documents, the size of each file, and the largest documents.

- **`--publication`**: list every document with its URL, what is published of it, and what was left out and why. It describes the last build.
- **`--format table|md|json`**: the output format. `md` suits a comment on a pull request.
- **`--index <dir>`**: look at an index in another folder.

## Exit codes

| Code | Meaning                                              |
| ---- | ---------------------------------------------------- |
| 0    | Success                                              |
| 1    | The build, the check, or the command failed          |
| 2    | Wrong options, or a problem in the configuration     |

## In CI

Build the index in the same job that builds the site, before the site's own build:

```yaml
- run: npm ci
- run: npx yoursearch build --strict
- run: npm run build
```

Set a time limit for the job, such as `timeout-minutes: 10` in GitHub Actions. Each document has a limit, but a build does not have one for all documents together. For pull requests from people you do not know, read [Building content you do not trust](./security.md#building-content-you-do-not-trust) first.
