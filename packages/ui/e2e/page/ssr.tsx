/**
 * Server rendering of the hydration test's tree (S-3). e2e/fixtures.ts bundles this for Node
 * with React 19 and calls `render()` once; the markup is served at /hydrate.
 */
import { renderToString } from 'react-dom/server';

import { HydrationApp } from './hydration-app.tsx';

export function render(): string {
  return renderToString(
    <HydrationApp
      factory={() => {
        throw new Error('no client is created on the server');
      }}
    />,
  );
}
