import type { SearchDocument } from '@yoursearch/core';
import { z } from 'zod';

const isoUtc = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
const primitive = z.union([z.string(), z.number().refine(Number.isFinite), z.boolean()]);

/**
 * Zod schema of a normalized `SearchDocument` (CONTENT_MODEL section 2), the final check
 * of the lifecycle. Lives here, not in core, so browser bundles never ship Zod (TD-05).
 */
export const searchDocumentSchema = z.strictObject({
  id: z.string().min(1).max(512),
  type: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1).optional(),
  content: z.string(),
  code: z.string().min(1).optional(),
  url: z.string().min(1),
  tags: z.array(z.string().min(1)),
  headings: z.array(
    z.strictObject({
      depth: z.union([
        z.literal(1),
        z.literal(2),
        z.literal(3),
        z.literal(4),
        z.literal(5),
        z.literal(6),
      ]),
      text: z.string().min(1),
      anchor: z.string().min(1).optional(),
    }),
  ),
  authors: z.array(z.strictObject({ name: z.string().min(1), url: z.string().min(1).optional() })),
  publishedAt: isoUtc.optional(),
  modifiedAt: isoUtc.optional(),
  language: z.string().min(2).optional(),
  source: z.strictObject({
    sourceId: z.string().min(1).max(64),
    adapter: z.string().min(1),
    format: z.enum(['markdown', 'mdx', 'json', 'pdf', 'html', 'text']),
    location: z.string().min(1),
    pointer: z.string().optional(),
    page: z.int().min(1).optional(),
    contentHash: z.string().regex(/^[0-9a-f]{64}$/),
  }),
  metadata: z.record(z.string(), z.union([z.null(), primitive, z.array(primitive)])).optional(),
});

/** Returns a readable problem description, or undefined when the document is valid. */
export function validateDocument(document: SearchDocument): string | undefined {
  const result = searchDocumentSchema.safeParse(document);
  if (result.success) return undefined;
  return result.error.issues
    .map((issue) => `${issue.path.join('.') || '(document)'}: ${issue.message}`)
    .join('; ');
}
