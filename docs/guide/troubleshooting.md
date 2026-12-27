# Troubleshooting

## Common problems

### A result opens a page that does not exist

The URLs in the index are not those of your site. `docs/install.md` becomes `/install` unless you say otherwise, because the source's own folder is not part of the URL. Set [`url`](./content-sources.md#urls), for example `{ "base": "/docs" }`, build again, and check the list with `npx yoursearch inspect --publication`.

### A result opens the page, but not the heading

The ids of the headings on your site differ from those that GitHub would give them. See [Heading anchors](./content-sources.md#heading-anchors).

### A page is not found

1. Is it in the index? `npx yoursearch inspect --publication` lists what is included, and what was left out and why: a draft, an invalid document, or one that is too large.
2. Does the terminal find it? Try `npx yoursearch query "your words" --explain`.
3. In MDX, text that a component creates from data is [not indexed](./content-sources.md#mdx).
4. If you set `fields`, a field that you did not list is [not searched](./configuration.md#fields).

### Searches still show old content

- Build the index before the site: `yoursearch build && vite build`.
- After a deploy, the host or a CDN may still have the old `manifest.json`. See [Cache headers](./hosting.md#cache-headers).

### Search runs on the main thread

The results are the same, but a large index can make the page stutter while it loads. `client.state.fallback` says why there is no Web Worker:

| Value         | Reason                                                                                          |
| ------------- | ----------------------------------------------------------------------------------------------- |
| `unsupported` | The browser has no Web Workers                                                                  |
| `blocked`     | The browser refused to create it, often because of [`worker-src`](./hosting.md#content-security-policy) or a script from another origin |
| `failed`      | It did not start, often because `worker.js` is missing or your policy blocks it                 |
| `mismatch`    | `worker.js` is from another version. Copy all files of the package again, and check your cache. |

### `integrity: 'unavailable'`

The page is on plain HTTP, where browsers do not offer the function that computes hashes. Search works, but the files are not verified. Use HTTPS. `localhost` counts as secure.

## Error codes in the browser

`client.state.error` or the error of a failed request has one of these codes. When `retryable` is `true`, call `client.preload()` to try again: the built-in "Try again" button does that.

| Code                       | What happened, and what to do                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------------- |
| `INDEX_FETCH_FAILED`       | A file could not be loaded: no network, an error from the host, a manifest that is not JSON, or a file on another origin. Open the address of the manifest in the browser. If you see your site's page instead of JSON, the file is missing there. |
| `INDEX_TOO_LARGE`          | The index is above the limit of the client. Make the index smaller, or raise [`maxIndexRawBytes`](./browser-runtime.md#options). |
| `INDEX_INTEGRITY_FAILED`   | A file is not what the manifest says. Often a deploy is in progress: try again. If it stays, something changes the files on the way, such as a tool that minifies JSON. |
| `INDEX_FORMAT_UNSUPPORTED` | The index is from an incompatible version, or damaged. Build it with the version that your site uses. |
| `ANALYZER_MISMATCH`        | The same: build the index again with the version that your site uses.                                |
| `DOCSTORE_INVALID`         | The files are from different builds. Publish all files of one build together.                        |
| `QUERY_INVALID`            | The request is not valid, such as a filter on a field that is not in `filters`, or a `limit` above 50. The message says what. |
| `ABORTED`                  | A newer search replaced this one, or the client was ended. Ignore it.                               |
| `WORKER_FAILED`            | The Web Worker stopped. Trying again starts a new one.                                              |
| `REQUEST_NOT_CLONEABLE`    | The request contains something that is not plain data, such as a function.                          |
| `INTERNAL_ERROR`           | Something unexpected, such as a missing script file. Try again. If it repeats, please [report it](https://github.com/Mahipkaushal/yoursearch/issues). |

## Messages of the build

An error stops the build and leaves the old index in place. A message names the file, and where possible the line.

| Code                    | What to do                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------ |
| `CONFIG_NOT_FOUND`      | Run the command in the folder of the configuration, or pass `--config`. `npx yoursearch init` writes one. |
| `CONFIG_INVALID`        | The message names the key. An unknown key is an error too.                                             |
| `CONFIG_AMBIGUOUS`      | There are several configuration files. Remove all but one, or pass `--config`.                         |
| `CONFIG_CODE_NOT_ALLOWED` | The configuration is a program. If you trust it, pass `--allow-code-config`.                         |
| `ADAPTER_OPTIONS_INVALID` | An option in `options` is wrong, or belongs to another adapter.                                      |
| `TITLE_MISSING`         | A JSON record has no title. Check `map.title`.                                                         |
| `URL_INVALID`           | The URL must start with `/` or `https://`.                                                             |
| `DUPLICATE_ID`          | Two documents have the same id. Change the `id` in the frontmatter or the field mapped to `id`.        |
| `DUPLICATE_URL`         | Two documents have the same URL. The first is kept. Check `url`, or whether two sources read the same file. |
| `MDX_SYNTAX_ERROR`      | The MDX is not valid. The message has the line and column.                                             |
| `FILE_TOO_LARGE`        | The file is above the [limit](./configuration.md#limits) and was left out. Split it, or raise the limit. |
| `BUDGET_EXCEEDED`       | The index is too large. Leave out code or content, or raise the [budget](./configuration.md#budgets).  |
| `BUILD_LOCKED`          | Another build is running in this folder. Wait for it.                                                  |
| `OUTDIR_NOT_DEDICATED`  | There are other files in `outDir`. They were left alone. Use a folder only for the index.              |

### MARKDOWN_TOO_COMPLEX

The structure of the document would take too long to parse. This protects the build, and it can also happen to real files that a program wrote, such as a list with tens of thousands of entries or a table with more than 50,000 cells. These limits cannot be changed. To solve it:

- Split the document into several.
- In MDX, move large data into an `export`, or into a file that the page imports.
- In MDX, put long code into a fenced code block.
- Or leave such documents out, with [`exclude`](./content-sources.md#files) or `"onInvalid": "skip"`.

### The build runs out of memory

See [Memory for the build](./installation.md#memory-for-the-build).

## Still stuck?

[Open an issue](https://github.com/Mahipkaushal/yoursearch/issues) with the version (`npx yoursearch --version`), the message, and a small example. Report a security problem [privately](https://github.com/Mahipkaushal/yoursearch/blob/main/SECURITY.md) instead.
