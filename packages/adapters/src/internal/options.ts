import type { z } from 'zod';

/** Readable, one-line-per-issue rendering of option validation errors. */
export function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path
        .map((p, i) => (typeof p === 'number' ? `[${p}]` : `${i === 0 ? '' : '.'}${String(p)}`))
        .join('');
      return `\n  - ${path === '' ? '(options)' : path}: ${issue.message}`;
    })
    .join('');
}
