// @yoursearch/adapters public API. Shared helpers under internal/ are not exported.
import type { ContentAdapter } from '@yoursearch/core';

import { jsonAdapter } from './json.ts';
import { markdownAdapter } from './markdown.ts';
import { mdxAdapter } from './mdx.ts';

export { jsonAdapter } from './json.ts';
export type { JsonOptions } from './json.ts';
export { markdownAdapter } from './markdown.ts';
export type { MarkdownOptions, UrlMapping } from './markdown.ts';
export { mdxAdapter } from './mdx.ts';
export type { MdxOptions } from './mdx.ts';
export { VERSION } from './version.ts';

/** The built-in adapters of v0.1, in name order. */
export const builtinAdapters: readonly ContentAdapter[] = [
  jsonAdapter,
  markdownAdapter,
  mdxAdapter,
];
