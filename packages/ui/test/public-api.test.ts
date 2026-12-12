/**
 * The public API of @yoursearch/ui/controller exports exactly the names planned for this
 * step (M4 planning review section 13, S1). No stub exports (ARCHITECTURE section 2.3).
 */
import { describe, expect, it } from 'vitest';

import * as controller from '../src/controller/index.ts';

describe('@yoursearch/ui/controller public API', () => {
  it('exports exactly the S1 utilities', () => {
    expect(Object.keys(controller).sort()).toEqual(['resultHref', 'safeHref', 'splitHighlights']);
  });

  it('keeps error classification internal', () => {
    expect('classifyError' in controller).toBe(false);
  });
});
