# M1 search playground

An interactive terminal prompt for trying `@yoursearch/core` by hand. It builds an index from a small sample corpus in memory, opens it again through the public API, and lets you type searches and suggestion requests.

This is a development aid for the M1 core. It is not a product package, and it has no files on disk, no browser UI, no server, and no database. It uses only the public exports of `@yoursearch/core`; `pnpm check-deps` enforces that.

## Install

From the repository root (Node.js 22.18 or later, pnpm through Corepack, see [CONTRIBUTING.md](../../CONTRIBUTING.md)):

```sh
pnpm install
```

## Run

```sh
pnpm playground           # interactive prompt
pnpm playground --demo    # run every sample input once and exit
pnpm playground --no-color
```

`pnpm playground` builds `@yoursearch/core` first, then starts `src/main.ts` with Node's built-in TypeScript support. Colour is used only when the output is a terminal. It is off for pipes, with `--no-color`, or when `NO_COLOR` is set.

You can also pipe queries in, one per line:

```sh
printf 'react server state\n/s react que\n' | pnpm playground
```

### Commands

| Input                         | Does                                                                                               |
| ----------------------------- | -------------------------------------------------------------------------------------------------- |
| `<text>`                      | Search, for example `useEffect cleanup`                                                            |
| `/s <text>`                   | Suggestions for the last term, for example `/s react que` (also `/suggest`)                        |
| `/filter tags=react type=doc` | Set filters. Values in one field are OR, and different fields are AND. `/filter` alone clears them |
| `/limit <n>`                  | Results per search (default 5)                                                                     |
| `/explain`                    | Toggle score explanations: engine score, multipliers, and the fields each term matched             |
| `/samples`, `/demo`           | List or run the sample inputs                                                                      |
| `/docs`                       | List the sample documents                                                                          |
| `/help`                       | Show the commands                                                                                  |
| `/exit`                       | Quit. `/quit`, `exit`, `quit`, Ctrl+D, and Ctrl+C also work                                        |

### What a result shows

```text
2 matches, showing 2 | all terms matched (AND) | 9.6 ms
terms: react server state
facets: type: doc 2 | tags: react 2, data-fetching 1, rendering 1

 1. Managing **server** **state** in **React** with TanStack Query  score 172.202462
    /guides/react-query
    heading: Caching and stale time -> /guides/react-query#caching-and-stale-time
    **Server** **state** lives on a remote **server** and is shared with other users, ...
    doc | tags: react, data-fetching | matched: react, server, stale, state
```

- **Header:** the total number of matches (exact, the whole match set, not just this page) and whether the query was **relaxed to OR**, which happens when no document contains every term. It also gives the time the call took.
- **terms:** the normalized query terms.
- **facets:** counts per filter value. They are disjunctive: a field's own filter does not narrow that field's counts, so you can see what selecting another value would give.
- **Results:** for each one, the title, URL, score, best matching heading with its deep link, and snippet. Highlights are bold yellow, or `**...**` without colour. The last line lists the type, tags, and the index terms that matched, after prefix and fuzzy expansion.

Behaviour worth knowing while testing (see [packages/core/README.md](../../packages/core/README.md)):

- Prefix matching applies to the last term only, from 3 characters. `/s go` suggests only the exact term `go`, not `golang`.
- Fuzzy matching starts at 4 characters, so `state` can also match `stale`.
- There is no phrase search; quotes are ignored.

## Extend the sample corpus

The documents are in [src/corpus.ts](src/corpus.ts). Add an entry with one of the helpers:

```ts
doc('guides/error-boundaries', {
  title: 'Catching render errors with error boundaries',
  description: 'Optional summary; searched with weight 1.5.',
  content: 'Body text. Searched and used for snippets.',
  code: 'Optional code; searched with a low weight (0.5).',
  tags: ['react'],
  headings: headings('When to use them', 'Resetting after an error'),
}),
```

- `doc`, `post`, and `note` set the document `type`, which you can filter with `/filter type=post`.
- The first argument becomes both the id and the URL (`/guides/error-boundaries`). Ids must be unique.
- `headings(...)` creates level-2 headings with GitHub-style anchors. The best matching heading's anchor becomes the result's deep link.
- Field weights are title 4, headings 2.5, tags 2, description 1.5, authors 1, content 1, code 0.5.
- `post` entries may set `publishedAt` (ISO 8601 UTC, for example `2026-03-14T00:00:00Z`).

To try a different corpus entirely, pass your own `SearchDocument[]` to `loadPlayground` in [src/main.ts](src/main.ts). The field contract is in [docs/CONTENT_MODEL.md](../../docs/CONTENT_MODEL.md). Index settings such as field weights, filter fields, and the prefix minimum go in the second argument of `loadPlayground`; see `IndexSettings` in `@yoursearch/core`.

To add a sample input, append it to [src/samples.ts](src/samples.ts). The smoke test checks that every sample returns at least one result or suggestion.

## Files

| File                      | Purpose                                                            |
| ------------------------- | ------------------------------------------------------------------ |
| `src/corpus.ts`           | Sample documents                                                   |
| `src/load.ts`             | Build, publish (in memory), and open the index with the public API |
| `src/session.ts`          | Command handling for the prompt, the demo, and the tests           |
| `src/format.ts`           | Terminal output                                                    |
| `src/main.ts`             | Entry point: arguments and readline                                |
| `test/playground.test.ts` | Smoke test, part of `pnpm test`                                    |
