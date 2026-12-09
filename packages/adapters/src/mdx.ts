import type { ContentAdapter } from '@yoursearch/core';
import { z } from 'zod';

import {
  createMarkdownLikeAdapter,
  markdownOptionsShape,
  type MarkdownOptions,
} from './internal/markdown-adapter.ts';

export interface MdxOptions extends MarkdownOptions {
  readonly jsx?:
    | {
        /** Components whose children are not indexed, e.g. `['Playground']`. */
        readonly excludeComponents?: readonly string[] | undefined;
        /** String-literal attributes to index per component, e.g. `{ Callout: ['title'] }`. */
        readonly indexAttributes?: Readonly<Record<string, readonly string[]>> | undefined;
      }
    | undefined;
}

const componentName = z.string().regex(/^[A-Za-z_$][\w$.:-]{0,127}$/);

/**
 * MDX adapter: `.mdx` files (CONTENT_MODEL section 6.2). MDX is parsed, never compiled or
 * executed: ESM and `{expressions}` are dropped, and JSX elements contribute their
 * children's text unless excluded.
 */
export const mdxAdapter: ContentAdapter<MdxOptions> = createMarkdownLikeAdapter<MdxOptions>({
  name: 'mdx',
  format: 'mdx',
  extensions: new Set(['.mdx']),
  mdx: true,
  schema: z.strictObject({
    ...markdownOptionsShape,
    jsx: z
      .strictObject({
        excludeComponents: z.array(componentName).optional(),
        indexAttributes: z.record(componentName, z.array(z.string().min(1))).optional(),
      })
      .optional(),
  }),
  jsx: (options) => ({
    excludeComponents: new Set(options.jsx?.excludeComponents ?? []),
    indexAttributes: new Map(Object.entries(options.jsx?.indexAttributes ?? {})),
  }),
});
