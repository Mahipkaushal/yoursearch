/**
 * Load and request errors in real browsers, in both execution modes (planning review
 * sections 7.1 and 7.2): network failures (T-M8), malformed responses (T-M5, T-M2, T-S2,
 * T-S3), integrity failures (T-I1, T-I2), and error ownership (T-ER1 subset: every
 * rejection is a client or core error with the specified `retryable`). In the Worker mode a
 * coded loading error does not fall back to the main thread (T-W9): the index is requested
 * once, and the failed attempt's Worker is terminated.
 */
import type { Fault } from './server.ts';
import {
  expect,
  fixture,
  MANIFEST_PATH,
  MODES,
  test,
  type ErrorInfo,
  type HarnessPage,
} from './fixtures.ts';

const indexBytes = (): Uint8Array => {
  const name = fixture.indexPath.slice('/search/'.length);
  const bytes = fixture.files.get(name);
  if (bytes === undefined) throw new Error('no index file');
  return bytes;
};

/** Same length, one byte changed (inside a JSON string, so only the hash can tell). */
function corrupted(bytes: Uint8Array): Uint8Array {
  const copy = Uint8Array.from(bytes);
  const at = copy.indexOf(0x61); // the first "a"
  copy[at] = 0x62;
  return copy;
}

const manifestWith = (changes: Record<string, unknown>): string =>
  JSON.stringify({ ...fixture.manifest, ...changes });

interface LoadCase {
  readonly name: string;
  readonly path: string;
  readonly fault: Fault;
  readonly error: Pick<ErrorInfo, 'kind' | 'code' | 'retryable'>;
  /** Paths that must never be requested. */
  readonly untouched?: readonly string[];
}

const fetchFailed = { kind: 'client', code: 'INDEX_FETCH_FAILED', retryable: true } as const;
const integrityFailed = {
  kind: 'client',
  code: 'INDEX_INTEGRITY_FAILED',
  retryable: true,
} as const;
const artifacts = (): string[] => [fixture.indexPath, ...fixture.chunkPaths];

const LOAD_CASES: readonly LoadCase[] = [
  { name: 'T-M8 manifest 404', path: MANIFEST_PATH, fault: { status: 404 }, error: fetchFailed },
  { name: 'T-M8 manifest 500', path: MANIFEST_PATH, fault: { status: 500 }, error: fetchFailed },
  {
    name: 'T-M8 manifest connection reset',
    path: MANIFEST_PATH,
    fault: { reset: true },
    error: fetchFailed,
  },
  {
    name: 'T-M5 manifest is an HTML page served with 200',
    path: MANIFEST_PATH,
    fault: {
      body: '<!doctype html><title>Page not found</title>',
      headers: { 'content-type': 'text/html; charset=utf-8' },
    },
    error: fetchFailed,
    untouched: artifacts(),
  },
  {
    name: 'T-M2 manifest formatVersion 2',
    path: MANIFEST_PATH,
    fault: { body: manifestWith({ formatVersion: 2 }) },
    error: { kind: 'core', code: 'INDEX_FORMAT_UNSUPPORTED', retryable: undefined },
    untouched: artifacts(),
  },
  { name: 'index 404', path: fixture.indexPath, fault: { status: 404 }, error: fetchFailed },
  {
    name: 'index connection reset',
    path: fixture.indexPath,
    fault: { reset: true },
    error: fetchFailed,
  },
  {
    name: 'T-I1 index corrupted, same length',
    path: fixture.indexPath,
    fault: { body: corrupted(indexBytes()) },
    error: integrityFailed,
  },
  {
    name: 'T-S2 index longer than declared',
    path: fixture.indexPath,
    fault: { body: Uint8Array.from([...indexBytes(), 0x20, 0x20]) },
    error: integrityFailed,
  },
  {
    name: 'T-S3 index shorter than declared',
    path: fixture.indexPath,
    fault: { body: indexBytes().subarray(0, indexBytes().byteLength - 7) },
    error: integrityFailed,
  },
];

async function expectRejection(
  harness: HarnessPage,
  id: number,
  expected: Pick<ErrorInfo, 'kind' | 'code' | 'retryable'>,
): Promise<ErrorInfo> {
  const outcome = await harness.run(id, 'search', { q: 'search' });
  if (outcome.ok) throw new Error('expected the search to reject');
  expect(outcome.error).toMatchObject(expected);
  return outcome.error;
}

for (const mode of MODES) {
  test.describe(`load errors (${mode.name})`, () => {
    for (const c of LOAD_CASES) {
      test(c.name, async ({ harness, site, page }) => {
        site.fault(c.path, c.fault);
        const id = await harness.create(mode.spec);
        await harness.preload(id);
        const state = await harness.state(id);
        // The state carries core's retryable (false) for core errors.
        expect(state).toMatchObject({
          status: 'error',
          error: { code: c.error.code, retryable: c.error.retryable ?? false },
        });
        // T-R3: a request in the error state rejects with the stored error.
        const error = await expectRejection(harness, id, c.error);
        expect(error.message).toBe((state as { error: { message: string } }).error.message);
        expect(await harness.statuses(id)).toEqual(['loading', 'error']);
        for (const path of c.untouched ?? []) expect(site.requestsFor(path), path).toHaveLength(0);
        if (c.path === fixture.indexPath && c.fault.reset !== true) {
          // T-W9: no main-thread repeat after a coded error from the Worker. Not checked for
          // resets: on a reset of a reused keep-alive connection the browser's network layer
          // retries the GET itself (observed: Chromium and WebKit once, Firefox up to nine
          // times), below the one fetch() the runtime makes.
          expect(site.requestsFor(fixture.indexPath)).toHaveLength(1);
        }
        // Section 7.1: a failed attempt terminates its Worker.
        await expect.poll(() => page.workers().length).toBe(0);
      });
    }

    test('T-I2 corrupted chunk: the generation is lost, ready -> error', async ({
      harness,
      site,
    }) => {
      for (const path of fixture.chunkPaths) {
        const bytes = fixture.files.get(path.slice('/search/'.length));
        if (bytes === undefined) throw new Error(`no chunk ${path}`);
        site.fault(path, { body: corrupted(bytes) });
      }
      const id = await harness.create(mode.spec);
      await harness.preload(id);
      expect(await harness.status(id)).toBe('ready');
      await expectRejection(harness, id, integrityFailed);
      expect(await harness.state(id)).toMatchObject({
        status: 'error',
        error: { code: 'INDEX_INTEGRITY_FAILED', retryable: true },
      });
      expect(await harness.statuses(id)).toEqual(['loading', 'ready', 'error']);
    });

    test('T-P3 an invalid request is a core QUERY_INVALID and leaves the state ready', async ({
      harness,
    }) => {
      const id = await harness.create(mode.spec);
      await harness.preload(id);
      const outcome = await harness.run(id, 'search', { q: 'search', limit: 0 });
      expect(outcome).toMatchObject({ ok: false, error: { kind: 'core', code: 'QUERY_INVALID' } });
      expect(await harness.status(id)).toBe('ready');
    });
  });
}
