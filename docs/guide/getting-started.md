# Getting started

In six steps you build a search index from two Markdown files and search it in a React page. You need Node.js 22.18 or later and npm.

Already have a site? Do steps 1, 3, and 4 there, and add the component of step 5 to your header.

## 1. Install the packages

In an empty folder:

```sh
npm init -y
npm install react react-dom @yoursearch/ui @yoursearch/runtime-browser
npm install --save-dev yoursearch vite
```

`yoursearch` is the command that builds the index. The two `@yoursearch` packages search it in the browser. Vite serves and builds the page.

## 2. Add content

Create `docs/install.md`:

```md docs/install.md
---
description: Install the command-line tool.
tags: [setup]
---

# Install

Install the tool with npm, then check that it runs.

## Requirements

You need Node.js 22.18 or later.
```

And `docs/theming.md`:

```md docs/theming.md
# Theming

Change the colors to match your brand.

## Dark mode

The theme follows the setting of the operating system.
```

## 3. Configure

```sh
npx yoursearch init
```

This finds the `docs` folder and writes `yoursearch.config.json`. Search results link to your pages, so the configuration must say which URL each file has. Replace the content of the file with this, which adds `url`:

```json yoursearch.config.json
{
  "$schema": "./node_modules/yoursearch/schema/yoursearch.config.schema.json",
  "outDir": "public/yoursearch",
  "sources": [
    {
      "id": "docs",
      "adapter": "markdown",
      "type": "doc",
      "options": {
        "include": ["docs/**/*.md"],
        "url": { "base": "/docs" }
      }
    }
  ],
  "filters": ["type", "tags", "source"],
  "store": { "content": "excerpt" }
}
```

Now `docs/install.md` has the URL `/docs/install`. If your site uses other URLs, see [how files become URLs](./content-sources.md#urls).

## 4. Build the index

```sh
npx yoursearch build
npx yoursearch query "dark mode"
```

`build` writes the index to `public/yoursearch/`. `query` searches it in the terminal, so you can check it before there is a page:

```text
1 match for "dark mode" (terms: dark mode)
...
 1. Theming  [doc]
    /docs/theming
    heading: Dark mode -> /docs/theming#dark-mode
```

Two folders are generated, so add them to `.gitignore`: `public/yoursearch/` and `.yoursearch/`.

## 5. Add the search dialog

Create `index.html`:

```html index.html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>My docs</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
```

And `src/main.jsx`:

```jsx src/main.jsx
import { createRoot } from 'react-dom/client';

import { createSearchClient } from '@yoursearch/runtime-browser';
import { SearchDialog, SearchProvider, useSearchClient } from '@yoursearch/ui/react';
import '@yoursearch/ui/styles.css';

function App() {
  const client = useSearchClient(() =>
    createSearchClient({ manifestUrl: '/yoursearch/manifest.json' }),
  );
  return (
    <SearchProvider client={client}>
      <SearchDialog />
    </SearchProvider>
  );
}

createRoot(document.getElementById('root')).render(<App />);
```

Start it, and open the address that Vite prints:

```sh
npx vite
```

Press Ctrl+K (Cmd+K on macOS) or the Search button, and type "dark". The index loads when you open the dialog, not before.

Choosing a result opens its URL. This small project has no page at `/docs/theming`, so Vite shows the same page again. On your site, it is the real page, at the heading that matched.

## 6. Build for production

Build the index first, then the site, because Vite copies `public/` into `dist/`:

```sh
npx yoursearch build
npx vite build
```

`dist/` now holds the page and the index as static files, for any web host. Run both commands whenever the content changes, for example in one `build` script in `package.json`:

```json
{
  "scripts": {
    "build": "yoursearch build && vite build"
  }
}
```

## Next

- [Content sources](./content-sources.md): MDX, JSON, tags, dates, and drafts.
- [React components](./react.md): filters, your own result layout, and single-page apps.
- [Hosting and caching](./hosting.md): what to check before you go live.
- [Security and public content](./security.md): everything in the index can be downloaded.
