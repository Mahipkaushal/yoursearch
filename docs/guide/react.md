# React components

`@yoursearch/ui/react` has a search dialog, and the parts to build your own layout. It works with React 18.3 and 19.

## A search dialog

```tsx
import { createSearchClient } from '@yoursearch/runtime-browser';
import { SearchDialog, SearchProvider, useSearchClient } from '@yoursearch/ui/react';
import '@yoursearch/ui/styles.css';

const FILTERS = [
  { field: 'type', label: 'Type' },
  { field: 'tags', label: 'Tags' },
] as const;

export function HeaderSearch() {
  const client = useSearchClient(() =>
    createSearchClient({ manifestUrl: '/yoursearch/manifest.json' }),
  );
  return (
    <SearchProvider client={client} facets>
      <SearchDialog filters={FILTERS} />
    </SearchProvider>
  );
}
```

- **`useSearchClient`** creates the client after the page has rendered, and ends it when the component is removed. On a server it returns `null`, so the component also works with server rendering.
- **`SearchProvider`** connects the components inside it to the client. `facets` asks for the numbers next to the filters. Leave it out when you have no filters.
- **`SearchDialog`** is a button that opens the dialog, also with Ctrl+K or Cmd+K. The fields in `filters` must be in [`filters` of the configuration](./configuration.md#filters).

Put it in a part of the page that stays, such as the header. The index loads once, when the reader opens the search.

## A search page

Without the dialog, place the parts where you want them:

```tsx
import type { SearchClient } from '@yoursearch/runtime-browser';
import { SearchBox, SearchFilters, SearchProvider, SearchResults } from '@yoursearch/ui/react';

const FILTERS = [{ field: 'type', label: 'Type' }] as const;

export function SearchPage({ client }: { client: SearchClient | null }) {
  return (
    <SearchProvider client={client} facets>
      <SearchBox autoFocus />
      <SearchFilters fields={FILTERS} />
      <SearchResults />
    </SearchProvider>
  );
}
```

Use one `SearchBox` and one `SearchResults` per provider. For a second search on the same page, use a second provider with its own client.

## Opening a result

By default, choosing a result opens its URL: in the same tab, or in a new one with Ctrl or Cmd held. In a single-page app, pass `onSelect` to use your router instead:

```tsx
import type { SearchSelection } from '@yoursearch/ui/controller';

/** `navigate` is your router's own function. */
export function openWith(navigate: (href: string) => void) {
  return ({ href, modifiers }: SearchSelection) => {
    if (href === undefined) return;
    if (modifiers.ctrlKey || modifiers.metaKey) {
      window.open(href, '_blank', 'noopener');
      return;
    }
    navigate(href);
  };
}
```

`href` is the URL of the heading that matched best, or of the page. It is `undefined` when the URL is not safe to open, for example a `javascript:` URL.

**Move the focus.** When a single-page app shows another page, the browser does not tell a screen reader. After the new page is there, focus the heading that `href` names, or the page's first heading:

```ts
export function focusHeading(id: string): void {
  const heading = document.getElementById(id) ?? document.querySelector<HTMLElement>('h1');
  if (heading === null) return;
  heading.tabIndex = -1;
  heading.focus();
}
```

If your app does nothing, the focus returns to the search button when the dialog closes. For an app that loads pages on demand, [examples/documentation](https://github.com/Mahipkaushal/yoursearch/tree/main/examples/documentation) keeps the dialog open until the page is ready.

## Your own result layout

`renderResult` returns the title and, if you like, details. The title names the result for screen readers, so keep it to the title.

```tsx
import { Highlight, SearchResults, type SearchResultsProps } from '@yoursearch/ui/react';

const renderResult: SearchResultsProps['renderResult'] = (result) => ({
  title: <Highlight text={result.document.title} ranges={result.titleHighlights} />,
  details: (
    <>
      <span>{result.document.type}</span>{' '}
      <Highlight text={result.snippet.text} ranges={result.snippet.highlights} />
    </>
  ),
});

export const Results = () => <SearchResults renderResult={renderResult} />;
```

- Define the function outside the component, so that it stays the same between renders.
- Do not put links or buttons in it: the whole row is the control.
- `result.document` has the title, URL, type, tags, dates, and the metadata you [publish](./configuration.md#store).
- `Highlight` puts matches in `<mark>` elements. Never insert text from the index as HTML.

To use it in the dialog, give `SearchDialog` its content as children: `<SearchBox />`, `<SearchFilters fields={FILTERS} />`, and `<SearchResults renderResult={renderResult} />`.

## Other words or another language

```tsx
import type { SearchMessages } from '@yoursearch/ui/react';

export const GERMAN: Partial<SearchMessages> = {
  trigger: 'Suchen',
  placeholder: 'Dokumentation durchsuchen',
  noResults: (query) => `Keine Ergebnisse für "${query}"`,
};
```

Pass it as `<SearchProvider messages={GERMAN}>`. The type lists every message; those you leave out stay in English.

## Keyboard

| Key                     | What it does                                              |
| ----------------------- | --------------------------------------------------------- |
| Ctrl+K or Cmd+K         | Opens the dialog. `shortcut={false}` turns it off.        |
| Arrow Down, Arrow Up    | Move through the results; the focus stays in the box      |
| Enter                   | Opens the active result                                   |
| Escape                  | Closes the dialog. Outside a dialog: closes the results, then clears the box. |
| Tab                     | Moves to the filters and buttons                          |

## More

- `useSearchState` reads parts of the state, such as the number of results, and `useSearchController` sets the query from your own code.
- The [README of `@yoursearch/ui`](../../packages/ui/README.md) describes every component, option, and class name.
- [Styling and theming](./styling.md) covers the looks.
