# Content sources

A source is a set of files, read by an adapter. `yoursearch.config.json` lists one or more:

```json yoursearch.config.json
{
  "sources": [
    {
      "id": "docs",
      "adapter": "markdown",
      "type": "doc",
      "options": { "include": ["docs/**/*.md"], "url": { "base": "/docs" } }
    },
    {
      "id": "blog",
      "adapter": "mdx",
      "type": "post",
      "options": { "include": ["blog/*.mdx"], "url": { "pattern": "/blog/{slug}" } }
    }
  ]
}
```

- **`id`** names the source. It is part of every document's id, and a filter value.
- **`adapter`** is `markdown`, `mdx`, or `json`.
- **`type`** is a label of your choice, for filters and for ranking. The default is `page`.
- **`options`** belong to the adapter.

When two sources have a document with the same URL, the source listed first wins, and the build warns.

## Files

All three adapters take the same file options:

| Option     | Meaning                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------ |
| `include`  | Patterns of the files to read, relative to the configuration file. Required.               |
| `exclude`  | Patterns to leave out. Hidden files and `node_modules` are always left out.                |
| `root`     | The folder that URLs and ids start from. Default: the fixed part shared by all `include` patterns, such as `docs`. |
| `url`      | How a file becomes a URL. See [URLs](#urls).                                               |
| `language` | The language of documents that do not name their own, such as `en`.                        |

Files outside the project folder are never read, also not through a symbolic link.

## Markdown

`markdown` reads `.md` and `.markdown` files, with GitHub's extensions (tables, task lists, strikethrough). It fills each field from the first of these that exists:

| Field         | From                                                                          |
| ------------- | ----------------------------------------------------------------------------- |
| Title         | `title` in the frontmatter, the first `#` heading, or the file name           |
| Description   | `description`, `summary`, or `excerpt`; or the first paragraph                |
| Tags          | `tags` or `keywords`: a list or one string                                    |
| Authors       | `author` or `authors`                                                         |
| Published     | `date`, `publishedAt`, or `published`                                         |
| Modified      | `updated`, `modifiedAt`, or `lastmod`                                         |
| Language      | `lang` or `language`                                                          |
| Draft         | `draft: true` leaves the page out, unless `includeDrafts` is on               |
| URL           | `permalink` (the whole URL) or `slug` (its last part)                         |
| Id            | `id`, or the source and path, such as `docs:guide/install`                    |

Any other frontmatter key is metadata. It stays private unless you [publish it](./configuration.md#store) or [filter by it](./configuration.md#filters).

Raw HTML becomes its text. The content of `script`, `style`, `iframe`, `template`, and `noscript` is left out.

Options of its own:

| Option        | Values                          | Meaning                                                                                     |
| ------------- | ------------------------------- | ------------------------------------------------------------------------------------------- |
| `code`        | `field`, `content`, `drop`      | Fenced code: a separate field with a low weight (default), part of the text, or left out     |
| `anchors`     | `github`, `none`                | Heading anchors as on GitHub (default), or none                                             |
| `frontmatter` | `{ "tags": "categories" }`      | Read a field from another key of yours                                                      |

### Heading anchors

A result links to the heading that matches best, such as `/docs/theming#dark-mode`. This works when your site gives its headings the same ids as GitHub does. `rehype-slug` does that, and so do many site generators. If your site makes other ids, set `"anchors": "none"`: results then link to the page.

## MDX

`mdx` reads `.mdx` files and takes every option of `markdown`. **MDX is parsed, never run:**

- Imports, exports, and `{expressions}` are left out.
- For a component, the text inside it is indexed, not what it would render.

Text that a component creates from data is therefore not found by a search. Two options control components:

```json
{
  "jsx": {
    "excludeComponents": ["Playground"],
    "indexAttributes": { "Callout": ["title"] }
  }
}
```

`excludeComponents` leaves components out with their content. `indexAttributes` adds the named attributes, when they are plain strings.

## JSON

`json` turns records into documents. For a file like this:

```json
{
  "projects": [
    {
      "slug": "rocket",
      "name": "Rocket",
      "summary": "A static site generator.",
      "stack": ["rust"],
      "team": [{ "name": "Ada" }],
      "github": { "stars": 120 }
    }
  ]
}
```

use this configuration:

```json yoursearch.config.json
{
  "sources": [
    {
      "id": "projects",
      "adapter": "json",
      "type": "project",
      "options": {
        "include": ["data/projects.json"],
        "records": "projects",
        "map": {
          "id": "slug",
          "title": "name",
          "description": "summary",
          "content": ["summary", "body"],
          "url": "/projects/{slug}",
          "tags": "stack",
          "authors": "team[].name",
          "metadata": { "stars": "github.stars" }
        }
      }
    }
  ]
}
```

- **`records`** is the path to the list. Leave it out when the file is a list itself, or one single record.
- **`map`** names the record field for each document field. Only mapped fields are read. `title` is required.
- **A path** can go deeper (`github.stars`) and through a list (`team[].name`). `description`, `content`, and `code` also take several paths, which are joined.
- **`url`** is a field that holds the URL, or a template. Values in a template are URL-encoded.
- Also available: `type`, `code`, `publishedAt`, `modifiedAt`, `language`, and `draft`.
- **`"contentFormat": "markdown"`** (next to `map`) reads the content as Markdown instead of plain text.

## URLs

For Markdown and MDX, `url` turns the path of a file, seen from the source's root, into its URL:

| Option          | Example           | Meaning                                                                                 |
| --------------- | ----------------- | --------------------------------------------------------------------------------------- |
| `base`          | `/docs`           | Put before the path: `docs/guide/install.md` becomes `/docs/guide/install`              |
| `pattern`       | `/blog/{slug}`    | A template instead, with `{path}`, `{dir}`, `{name}`, and `{slug}`                      |
| `trailingSlash` | `always`          | `never` (default), `always`, or `preserve` (as the pattern has it)                      |
| `index`         | `keep`            | `strip` (default) gives `guide/index.md` the URL `/guide`; `keep` gives `/guide/index`  |

For the file `docs/guide/install.md` in a source with the root `docs`, `{path}` is `guide/install`, `{dir}` is `guide`, and `{name}` is `install`. `{slug}` is the `slug` of the frontmatter, or else the name.

Without `url`, the file above has the URL `/guide/install`: **the folder `docs` itself is not part of it.**

If your site is served below a path, such as `https://example.com/project/`, put that path in `base` or `pattern`. See [Hosting](./hosting.md#a-site-below-a-path).

A URL must start with `/` or `https://`. Check the result with `npx yoursearch inspect --publication`, which lists every URL.

## Invalid and oversized documents

A document without a title, with an unusable URL, or with broken syntax fails the build by default, and the message names the file and line. To leave such documents out with a warning, set `"onInvalid": "skip"`, for everything or for one source.

A file above the size limit (2 MiB for Markdown and MDX, 20 MiB for JSON) or a binary file is left out, and the build reports it. Very long text is cut: at 200,000 characters of text and 100,000 of code.

Markdown and MDX with a structure that would take very long to parse, such as thousands of separate small lists, are invalid too. See [`MARKDOWN_TOO_COMPLEX`](./troubleshooting.md#markdown_too_complex).
