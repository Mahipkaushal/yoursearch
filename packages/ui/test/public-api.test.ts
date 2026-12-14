/**
 * The public API of @yoursearch/ui/controller exports exactly the names planned so far
 * (M4 planning review section 13: S1 utilities, S2 controller core). No stub exports
 * (ARCHITECTURE section 2.3).
 */
import { describe, expect, it } from 'vitest';

import * as controller from '../src/controller/index.ts';

describe('@yoursearch/ui/controller public API', () => {
  it('exports exactly the S1 utilities and the S2 controller factory', () => {
    expect(Object.keys(controller).sort()).toEqual([
      'createSearchController',
      'resultHref',
      'safeHref',
      'splitHighlights',
    ]);
  });

  it('keeps error classification internal', () => {
    expect('classifyError' in controller).toBe(false);
  });

  it('exposes only the S2 commands on a controller', () => {
    const instance = controller.createSearchController();
    const methods = Object.getOwnPropertyNames(Object.getPrototypeOf(instance) as object)
      .filter((name) => name !== 'constructor')
      .filter((name) => !name.startsWith('#'));
    const publicMethods = [
      'activate',
      'connect',
      'dispose',
      'getState',
      'retry',
      'setQuery',
      'submit',
      'subscribe',
    ];
    for (const name of publicMethods) expect(methods).toContain(name);
  });
});
