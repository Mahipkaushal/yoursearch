# Browser runtime

`@yoursearch/runtime-browser` loads the index and searches it, with any framework or none. The [React components](./react.md) use it too.

## With a bundler

```ts
import { createSearchClient } from '@yoursearch/runtime-browser';

const client = createSearchClient({ manifestUrl: '/yoursearch/manifest.json' });

const response = await client.search({ q: 'dark mode' });
for (const result of response.results) {
  console.log(result.document.title, result.bestHeading?.url ?? result.document.url);
}
```

Create one client per page and keep it. The first search loads the index. Vite needs no extra settings, neither for the build nor for its development server.

## Without a bundler

Copy the folder `node_modules/@yoursearch/runtime-browser/dist/standalone/` into your site, for example as `runtime/`, and import it from a module script:

```html
<label>Search <input id="q" type="search" /></label>
<ol id="results"></ol>
<script type="module" src="/main.js"></script>
```

```js main.js
import { createSearchClient } from './runtime/client.js';

const input = document.getElementById('q');
const results = document.getElementById('results');
const client = createSearchClient({ manifestUrl: '/yoursearch/manifest.json' });

input.addEventListener('focus', () => client.preload());
input.addEventListener('input', async () => {
  try {
    const response = await client.search({ q: input.value });
    results.replaceChildren(
      ...response.results.map((result) => {
        const link = document.createElement('a');
        link.href = result.document.url;
        link.textContent = result.document.title;
        const item = document.createElement('li');
        item.append(link);
        return item;
      }),
    );
  } catch (error) {
    // A newer search replaced this one.
    if (error.code !== 'ABORTED') throw error;
  }
});
```

Copy the whole folder: its files belong together. Copy it again with every update of the package.

## Options

| Option               | Default  | Meaning                                                                                         |
| -------------------- | -------- | ----------------------------------------------------------------------------------------------- |
| `manifestUrl`        | required | Where `manifest.json` is, relative to the page or absolute                                      |
| `preload`            | `none`   | When to load the index: at the first search (`none`), at once (`eager`), or when the page is idle (`idle`) |
| `worker`             | built in | `false` searches on the main thread. A function returns a `Worker` that you create yourself.    |
| `maxIndexRawBytes`   | 25 MiB   | Refuse a larger index before downloading it. In bytes.                                          |
| `docStoreCacheBytes` | 8 MiB    | How much of the result texts to keep in memory. In bytes.                                       |

A wrong option throws a `TypeError` at once.

`preload: 'none'` is right for most sites: readers who do not search download nothing. Call `client.preload()` when the search box gets the focus, so that loading starts before the first letter.

## Searching

```ts
import type { SearchClient } from '@yoursearch/runtime-browser';

export async function example(client: SearchClient) {
  const response = await client.search({
    q: 'install',
    limit: 10,
    offset: 0,
    filters: { type: ['doc', 'guide'], tags: ['setup'] },
  });
  const { suggestions } = await client.suggest({ q: 'inst' });
  return { total: response.total, facets: response.facets, suggestions };
}
```

- **`filters`**: values of one field are alternatives; different fields must all match. The fields must be in [`filters` of the configuration](./configuration.md#filters).
- **`response.total`** counts all matches, not only this page.
- **`response.facets`** counts the matches for each filter value.
- **`response.query.relaxed`** is `true` when no document has every word, and these have only some.
- **Each result** has `document`, `snippet`, `titleHighlights`, `bestHeading`, and `score`. Highlights are pairs of positions in the text. Show the text as text, never as HTML.

A new search cancels the one before it: that one fails with the code `ABORTED`, which you can ignore. Searches and suggestions do not cancel each other. You can also pass `{ signal }` to cancel a request yourself.

## States

`client.state` says what the client is doing, and `client.subscribe(listener)` reports each change.

| Status    | Meaning                | Also has                                                                             |
| --------- | ---------------------- | ------------------------------------------------------------------------------------ |
| `idle`    | Nothing loaded yet     |                                                                                      |
| `loading` | The index is loading   | `loadedBytes` and `totalBytes`                                                       |
| `ready`   | Searches work          | `execution` (`worker` or `main-thread`), `integrity`, and `fallback`                 |
| `error`   | Loading failed         | `error.code`, `error.message`, and `error.retryable`                                 |

**Retry.** When `error.retryable` is `true`, call `client.preload()` to load again. The client never retries by itself. `preload()` never fails: read `client.state` afterwards.

**Fallback.** When a Web Worker cannot be used, the client searches on the main thread, with the same results. `fallback` says why: see [Troubleshooting](./troubleshooting.md#search-runs-on-the-main-thread).

`client.destroy()` ends the client and frees its memory.

## Errors

A failed request rejects with an error that has a `code`. Handle errors by that code:

```ts
import { SearchClientError, type SearchClient } from '@yoursearch/runtime-browser';

export async function titles(client: SearchClient, q: string): Promise<string[] | undefined> {
  try {
    return (await client.search({ q })).results.map((result) => result.document.title);
  } catch (error) {
    if (error instanceof SearchClientError && error.code === 'ABORTED') return undefined;
    throw error;
  }
}
```

Every code is explained in [Troubleshooting](./troubleshooting.md#error-codes-in-the-browser).

## A controller for your own interface

`@yoursearch/ui/controller` has the behaviour of a search box without any markup: waiting while the reader types, paging, filters, and the keyboard and ARIA attributes of a combobox. It needs no framework:

```ts
import { createSearchClient } from '@yoursearch/runtime-browser';
import { createSearchController } from '@yoursearch/ui/controller';

export function connect(input: HTMLInputElement, render: (titles: string[]) => void) {
  const client = createSearchClient({ manifestUrl: '/yoursearch/manifest.json' });
  const controller = createSearchController();
  controller.connect(client);
  controller.subscribe(() => {
    render(controller.getState().results.map((result) => result.document.title));
  });
  input.addEventListener('focus', () => {
    controller.activate();
  });
  input.addEventListener('input', () => {
    controller.setQuery(input.value);
  });
  return () => {
    controller.dispose();
    client.destroy();
  };
}
```

The [README of `@yoursearch/ui`](../../packages/ui/README.md#the-controller) describes it in full.
