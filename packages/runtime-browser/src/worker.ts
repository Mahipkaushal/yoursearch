/**
 * The Worker entry (TD-28 M3-D9): binds the Worker runtime to the Worker's global scope.
 * Bundled into the self-contained `worker.js` in step S7.
 *
 * The package is typed with the DOM library only. A Worker's global scope provides the two
 * members `WorkerScope` declares (`postMessage`, `addEventListener`), which is all this
 * entry uses, so no separate WebWorker-typed program is needed.
 */
import { serveWorker } from './worker-runtime.ts';

serveWorker(globalThis);
