# Configuration reference

`yoursearch.config.json` is plain data: loading it never runs code. The folder it is in is the project root, and every path in it is relative to that folder and must stay inside it. An unknown key is an error, so a spelling mistake does not go unnoticed.

`npx yoursearch init` writes a first version. With the `$schema` line it contains, editors complete and check the keys.

Only `sources` is required. A small complete example:

```json yoursearch.config.json
{
  "$schema": "./node_modules/yoursearch/schema/yoursearch.config.schema.json",
  "outDir": "public/yoursearch",
  "sources": [
    {
      "id": "docs",
      "adapter": "markdown",
      "type": "doc",
      "options": { "include": ["docs/**/*.md"], "url": { "base": "/docs" } }
    }
  ],
  "filters": ["type", "tags"],
  "store": { "content": "excerpt" }
}
```

## Top level

| Key             | Default             | Meaning                                                                                         |
| --------------- | ------------------- | ----------------------------------------------------------------------------------------------- |
| `$schema`       | none                | For editors. The build ignores it.                                                              |
| `outDir`        | `public/yoursearch` | Where the index is written. A folder of its own, inside the project.                            |
| `sources`       | required            | What to index. See [Content sources](./content-sources.md).                                     |
| `includeDrafts` | `false`             | Index documents marked `draft: true`.                                                           |
| `onInvalid`     | `error`             | An invalid document fails the build (`error`) or is left out with a warning (`skip`). A source can set its own `onInvalid`. |
| `filters`       | `[]`                | The fields that searches can filter and count by. See [filters](#filters).                      |

## filters

A list of `type`, `tags`, `source`, `language`, `authors`, and `metadata.<key>`, for example:

```json
{ "filters": ["type", "tags", "metadata.version"] }
```

Only fields in this list can be used in a filter. Their values become public with the index.

## store

What is published for each document, next to its title, URL, tags, headings, and dates. All of it is public.

| Key            | Default   | Meaning                                                                                               |
| -------------- | --------- | ----------------------------------------------------------------------------------------------------- |
| `content`      | `excerpt` | The text for snippets: the beginning (`excerpt`), all of it (`full`), or nothing (`none`)             |
| `excerptChars` | `20000`   | The length of the excerpt                                                                             |
| `metadata`     | `[]`      | The metadata keys to publish, so that your page can show them                                         |

With `none`, results have no snippet. The words of the text are still in the index: this setting does not make content private. See [Security and public content](./security.md).

## fields

How much a match in each field counts. The defaults:

| Field         | Weight |
| ------------- | ------ |
| `title`       | 4      |
| `headings`    | 2.5    |
| `tags`        | 2      |
| `description` | 1.5    |
| `authors`     | 1      |
| `content`     | 1      |
| `code`        | 0.5    |

If you set `fields`, list every field you want: a field that is missing is not searched.

## ranking

| Key               | Default | Meaning                                                                                              |
| ----------------- | ------- | ---------------------------------------------------------------------------------------------------- |
| `typeBoost`       | `{}`    | Multiply the score of a type, such as `{ "guide": 1.5, "changelog": 0.5 }`                           |
| `exactTitleBoost` | `1.5`   | Multiply the score when the query is the whole title (1 to 100)                                      |
| `recency`         | `null`  | Prefer newer documents. See below.                                                                   |
| `bm25`            | `{ "k": 1.2, "b": 0.7, "d": 0.5 }` | The parameters of the ranking formula. Rarely worth changing.             |

For a blog, `recency` can help:

```json
{
  "ranking": { "recency": { "field": "publishedAt", "halfLifeDays": 365, "weight": 0.5 } }
}
```

`field` is `publishedAt` or `modifiedAt`. The newest document gets the full extra weight (here 1.5 times its score), one that is 365 days older half of the extra, and so on. Age is counted from the newest document, not from today, so the same content always gives the same index.

To see why a result is where it is, use [`query --explain`](./cli.md#query).

## query

How searches behave. The values are part of the index, so the browser and the command line agree.

| Key               | Default | Meaning                                                                                       |
| ----------------- | ------- | --------------------------------------------------------------------------------------------- |
| `combineWith`     | `AND`   | A result has every word (`AND`) or at least one (`OR`)                                        |
| `relaxToOr`       | `true`  | When no document has every word, show those with some of them                                 |
| `prefix`          | `true`  | The last word also matches longer words: `inst` finds `install`                               |
| `prefixMinLength` | `3`     | The last word needs this many characters for that                                             |
| `fuzzy`           | `true`  | Accept small spelling mistakes                                                                |
| `fuzziness`       | `0.2`   | Mistakes allowed, as a part of the word's length (at most 0.5)                                |
| `fuzzyMinLength`  | `4`     | Shorter words must be spelled exactly                                                         |
| `maxFuzzy`        | `2`     | The most mistakes in one word                                                                 |
| `weights`         | `{ "fuzzy": 0.45, "prefix": 0.375 }` | How much such matches count, compared with an exact one          |

Limits of one request. A query that is too long is cut. Asking for more results, a higher offset, or more filter values than allowed is an error.

| Key                   | Default | Meaning                             |
| --------------------- | ------- | ----------------------------------- |
| `maxQueryChars`       | `256`   | Characters of the query             |
| `maxQueryTerms`       | `12`    | Words of the query                  |
| `defaultLimit`        | `10`    | Results per page                    |
| `maxLimit`            | `50`    | The most results per page           |
| `maxOffset`           | `500`   | How far a search can page           |
| `maxFacetValues`      | `50`    | Values counted per filter field     |
| `maxFilterValues`     | `50`    | Values in one filter                |
| `defaultSuggestLimit` | `5`     | Suggestions                         |
| `maxSuggestLimit`     | `10`    | The most suggestions                |

## analyzer

How text is split into words.

| Key              | Default                         | Meaning                                                                       |
| ---------------- | ------------------------------- | ----------------------------------------------------------------------------- |
| `foldDiacritics` | `true`                          | `cafe` finds `café`                                                           |
| `splitCompounds` | `true`                          | `user` finds `getUserName`, and `config` finds `vite.config`                  |
| `preserve`       | `[".net", "c#", "c++", "f#"]`   | Words with signs that would otherwise be dropped. Setting it replaces the list. |
| `minTokenLength` | `2`                             | Shorter words are ignored                                                     |
| `maxTokenLength` | `64`                            | Longer words are ignored                                                      |

## site

| Key         | Default | Meaning                                                                                             |
| ----------- | ------- | --------------------------------------------------------------------------------------------------- |
| `baseUrl`   | none    | The address of your site, such as `https://example.com`. It is used to recognize that `/docs/a` and `https://example.com/docs/a` are the same page. |
| `allowHttp` | `false` | Allow document URLs with `http://`. With `--strict`, this also needs the option `--allow-http`.     |

## dedupe

| Key       | Default | Meaning                                                                                        |
| --------- | ------- | ---------------------------------------------------------------------------------------------- |
| `ids`     | `error` | Two documents with the same id: fail, or keep the `first`                                      |
| `urls`    | `first` | Two documents with the same URL: keep the first and warn, or `error`                           |
| `content` | `warn`  | The same text at two URLs: both are kept, with a warning, or without one (`off`)               |

## limits

Limits on the input, against mistakes and hostile files.

| Key                  | Default          | Meaning                                                              |
| -------------------- | ---------------- | -------------------------------------------------------------------- |
| `markdownFileBytes`  | 2 MiB            | A larger Markdown or MDX file is left out. At most 16 MiB.           |
| `jsonFileBytes`      | 20 MiB           | A larger JSON file is left out. At most 160 MiB.                     |
| `frontmatterBytes`   | 64 KiB           | The size of the frontmatter                                          |
| `yamlAliasCount`     | 50               | YAML aliases in the frontmatter                                      |
| `astDepth`           | 256              | How deeply Markdown can be nested. Deeper content is left out.       |
| `jsonRecordsPerFile` | 50,000           | Records in one JSON file                                             |
| `documentsPerSource` | 50,000           | Documents in one source                                              |
| `documentsTotal`     | 100,000          | Documents in total                                                   |
| `contentChars`       | 200,000          | Characters of text per document. The rest is cut.                    |
| `codeChars`          | 100,000          | Characters of code per document. The rest is cut.                    |

Sizes are written in bytes: `2097152` is 2 MiB. The two file sizes can only go above their maximum with the option `--allow-unsafe-limits`.

## budgets

The build fails when the index becomes too large for a browser, and warns earlier.

| Key                      | Default | Meaning                                          |
| ------------------------ | ------- | ------------------------------------------------ |
| `maxIndexRawBytes`       | 25 MiB  | The index as the browser holds it: fail above    |
| `warnIndexRawBytes`      | 10 MiB  | The same: warn above                             |
| `maxIndexTransferBytes`  | 5 MiB   | The index compressed with gzip: fail above       |
| `warnIndexTransferBytes` | 2 MiB   | The same: warn above                             |

The browser has its own limit of 25 MiB. If you raise `maxIndexRawBytes`, raise [`maxIndexRawBytes` of the client](./browser-runtime.md#options) as well.

To make an index smaller, leave out code (`"code": "drop"` in the source) or index less.

## docStore

The texts of the results are in separate files, which the browser loads when it shows them.

| Key                | Default | Meaning                                                                  |
| ------------------ | ------- | ------------------------------------------------------------------------ |
| `chunkTargetBytes` | 256 KiB | The size of these files                                                  |
| `maxChunkBytes`    | 1 MiB   | The most for one file. One very large document can reach it with `"content": "full"`. |

## A configuration in TypeScript

You need one only for an adapter of your own. `npx yoursearch init --format ts` writes `yoursearch.config.ts`. Such a file is a program with all your permissions, so it is loaded only when you say so:

```sh
npx yoursearch build --allow-code-config
```

Do not use this option for code that you do not trust. The adapter contract is described in the [content model](../CONTENT_MODEL.md).

There can be only one configuration file. If there are several, name one with `--config`.
