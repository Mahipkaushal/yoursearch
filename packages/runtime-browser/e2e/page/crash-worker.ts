/**
 * A test Worker for T-WL2 (a crash after `ready`), served at /e2e/crash-worker.js. It is
 * the real built Worker (/runtime/worker.js) plus one listener, registered before the
 * runtime's own, that intercepts a search for `CRASH_QUERY`: the runtime never sees that
 * request, and the Worker crashes with an uncaught exception instead. Everything else
 * passes through unchanged. (e2e/lifecycle.spec.ts repeats the query text: importing this
 * module would run it.)
 */
const CRASH_QUERY = 'crash-the-worker';

self.addEventListener('message', (event: MessageEvent) => {
  const data = event.data as { type?: unknown; request?: { q?: unknown } } | null;
  if (data?.type === 'search' && data.request?.q === CRASH_QUERY) {
    event.stopImmediatePropagation();
    setTimeout(() => {
      throw new Error('test Worker crash');
    }, 0);
  }
});

await import(new URL('/runtime/worker.js', self.location.href).href);

// A module (top-level await), but it exports nothing.
export {};
