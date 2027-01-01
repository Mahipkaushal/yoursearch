# @yoursearch/adapters

## 0.1.0

### Minor Changes

- First release. The content adapters of YourSearch for Markdown, MDX, and JSON files.

  - Markdown with GitHub's extensions and YAML frontmatter. Heading anchors are the same as those of `rehype-slug`.
  - MDX is parsed and never run. The text inside components is indexed, and named string attributes if you list them.
  - JSON records, mapped to document fields by their paths. Fields that are not mapped are never indexed.
  - Limits for file size, nesting, and parsing work. A file that is too large or too complex is reported and not indexed.

  Known limits:

  - Needs Node.js 22.18 or later.
  - Text that an MDX component creates from data is not found, because components do not run.
  - PDF files and web pages are not read.
  - Before 1.0, a minor version can change the API, the options, or what is indexed. Keep all YourSearch packages on the same version, and build the index again after an update.

### Patch Changes

- Updated dependencies
  - @yoursearch/core@0.1.0
