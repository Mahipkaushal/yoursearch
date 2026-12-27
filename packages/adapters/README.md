# @yoursearch/adapters

The built-in YourSearch content adapters for v0.1: `markdown`, `mdx`, and `json`.

## Install

```sh
npm install --save-dev @yoursearch/adapters
```

Requires Node.js 22.18 or later. The CLI (`yoursearch`) depends on it; install it directly to pass adapters to `build()` from `@yoursearch/indexing`.

## Usage

The options of each adapter are in [Content sources](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/guide/content-sources.md) in the user guide.

```ts
import { builtinAdapters, markdownAdapter, mdxAdapter, jsonAdapter } from '@yoursearch/adapters';
import { mdxAdapter } from '@yoursearch/adapters/mdx'; // a single adapter
```

- **markdown** (`.md`, `.markdown`): GFM, YAML frontmatter (core schema, alias and size limits, no custom tags), raw HTML reduced to text (`script`, `style`, and similar elements dropped). Heading anchors match `rehype-slug`.
- **mdx** (`.mdx`): parsed, **never compiled or executed**. ESM and `{expressions}` are dropped. JSX elements contribute their children's text, except components in `jsx.excludeComponents`. String attributes listed in `jsx.indexAttributes` are indexed.
- **json** (`.json`): records selected with a dot path (`records`) and mapped to fields (`map`), with URL templates such as `/projects/{slug}`. Unmapped fields are never indexed. Prototype keys invalidate the file.

Every adapter emits plain text only, and bounds its work with the ingestion limits (file size, frontmatter size, YAML aliases, syntax-tree depth, records per file). Malformed files are reported as invalid documents or skipped with a reason; they never crash the build. Markdown and MDX also have a fixed, deterministic budget on parsing work: a document whose structure would take too long to parse is rejected before parsing (`MARKDOWN_TOO_COMPLEX`).

The adapter contract (`ContentAdapter`, `DocumentDraft`, ...) is exported as types from `@yoursearch/core`, so third-party adapters need no dependency on this package. See the [content model, sections 5-6](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/CONTENT_MODEL.md).

## License

MIT. Source and issues: [github.com/Mahipkaushal/yoursearch](https://github.com/Mahipkaushal/yoursearch).
