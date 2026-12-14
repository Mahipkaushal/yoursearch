/**
 * The public API of @yoursearch/ui/controller exports exactly the planned names (M4 planning
 * review section 13: S1 utilities, S2 controller core, S3 interaction model). No stub exports
 * (ARCHITECTURE section 2.3).
 */
import { describe, expect, it } from 'vitest';

import * as controller from '../src/controller/index.ts';

describe('@yoursearch/ui/controller public API', () => {
  it('exports exactly the utilities and the controller factory', () => {
    expect(Object.keys(controller).sort()).toEqual([
      'createSearchController',
      'resultHref',
      'safeHref',
      'splitHighlights',
    ]);
  });

  it('keeps error classification and the announcement delay internal', () => {
    expect('classifyError' in controller).toBe(false);
    expect('ANNOUNCEMENT_DELAY_MS' in controller).toBe(false);
  });

  it('a controller has the planned commands and ids', () => {
    const instance = controller.createSearchController({ idPrefix: 'x' });
    const methods = Object.getOwnPropertyNames(Object.getPrototypeOf(instance) as object);
    for (const name of [
      'activate',
      'clearFilters',
      'connect',
      'dispose',
      'getComboboxAttributes',
      'getListboxAttributes',
      'getOptionAttributes',
      'getState',
      'handleKeyDown',
      'loadMore',
      'retry',
      'select',
      'setActiveIndex',
      'setExpanded',
      'setFilter',
      'setQuery',
      'submit',
      'subscribe',
      'toggleFilter',
    ]) {
      expect(methods, name).toContain(name);
    }
    expect(instance.ids.combobox).toBe('x-input');
  });
});
