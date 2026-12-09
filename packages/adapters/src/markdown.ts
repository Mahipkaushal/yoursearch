import type { ContentAdapter } from '@yoursearch/core';
import { z } from 'zod';

import {
  createMarkdownLikeAdapter,
  markdownOptionsShape,
  type MarkdownOptions,
} from './internal/markdown-adapter.ts';

export type { MarkdownOptions } from './internal/markdown-adapter.ts';
export type { UrlMapping } from './internal/url-mapping.ts';

/** Markdown adapter: `.md` and `.markdown` files (CONTENT_MODEL section 6.1). */
export const markdownAdapter: ContentAdapter<MarkdownOptions> = createMarkdownLikeAdapter({
  name: 'markdown',
  format: 'markdown',
  extensions: new Set(['.md', '.markdown']),
  mdx: false,
  schema: z.strictObject(markdownOptionsShape),
});
