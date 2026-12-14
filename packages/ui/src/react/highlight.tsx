/**
 * `Highlight` (M4 planning review section 6.3): text with highlight ranges as text nodes and
 * `<mark>` elements, never HTML (invariant I6). Text that looks like markup stays text.
 */
import { Fragment, type ReactNode } from 'react';

import type { HighlightRange } from '@yoursearch/core';

import { splitHighlights } from '../controller/index.ts';

export interface HighlightProps {
  readonly text: string;
  /** UTF-16 `[start, end)` ranges into `text`, as core reports them. */
  readonly ranges: readonly HighlightRange[];
  /** Class of the wrapping `<span>`. */
  readonly className?: string;
}

/** A `<span>` holding the text, with each highlighted part in `<mark class="ys-highlight">`. */
export function Highlight({ text, ranges, className }: HighlightProps): ReactNode {
  return (
    <span className={className}>
      {splitHighlights(text, ranges).map((segment, index) =>
        segment.highlighted ? (
          <mark key={index} className="ys-highlight">
            {segment.text}
          </mark>
        ) : (
          <Fragment key={index}>{segment.text}</Fragment>
        ),
      )}
    </span>
  );
}
