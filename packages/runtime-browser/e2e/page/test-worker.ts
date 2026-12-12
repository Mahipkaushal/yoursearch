/**
 * A test Worker, served at /e2e/test-worker.js?mode=<mode>. It is the real built Worker
 * (/runtime/worker.js) with one fault injected before the runtime starts:
 *
 * - `crash-on-search` (T-WL2, T-W11): a listener registered before the runtime's own
 *   intercepts a search for `CRASH_QUERY`. The runtime never sees that request, and the
 *   Worker crashes with an uncaught exception instead. Everything else passes through.
 * - `stale-hello` (T-W8): the `hello` reports another runtime build, as a stale cached
 *   `worker.js` next to a newer client would. If an `init` ever arrives, the Worker requests
 *   `STALE_INIT_BEACON`, so the server log shows it.
 * - `digest-throws` (T-W10): `crypto.subtle.digest` throws a `TypeError`, an unexpected
 *   exception inside the Worker's load. The runtime reports it with origin `unexpected`.
 *
 * The specs repeat the query text and the beacon path: importing this module would run it.
 */
const CRASH_QUERY = 'crash-the-worker';
const STALE_INIT_BEACON = '/e2e/stale-worker-received-init';

const mode = new URLSearchParams(self.location.search).get('mode');

switch (mode) {
  case 'crash-on-search':
    self.addEventListener('message', (event: MessageEvent) => {
      const data = event.data as { type?: unknown; request?: { q?: unknown } } | null;
      if (data?.type === 'search' && data.request?.q === CRASH_QUERY) {
        event.stopImmediatePropagation();
        setTimeout(() => {
          throw new Error('test Worker crash');
        }, 0);
      }
    });
    break;
  case 'stale-hello': {
    const scope = self as unknown as { postMessage: (message: unknown) => void };
    const post = scope.postMessage.bind(scope);
    scope.postMessage = (message: unknown) => {
      const m = message as { type?: unknown; runtime?: unknown } | null;
      post(m?.type === 'hello' ? { ...m, runtime: `${String(m.runtime)}-stale` } : message);
    };
    self.addEventListener('message', (event: MessageEvent) => {
      if ((event.data as { type?: unknown } | null)?.type === 'init') {
        void fetch(new URL(STALE_INIT_BEACON, self.location.href));
      }
    });
    break;
  }
  case 'digest-throws':
    Object.defineProperty(crypto.subtle, 'digest', {
      value: () => {
        throw new TypeError('injected digest failure');
      },
    });
    break;
  default:
    throw new Error(`unknown test Worker mode ${String(mode)}`);
}

await import(new URL('/runtime/worker.js', self.location.href).href);

// A module (top-level await), but it exports nothing.
export {};
