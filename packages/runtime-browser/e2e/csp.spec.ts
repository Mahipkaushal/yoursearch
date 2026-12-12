/**
 * Content Security Policy in real browsers (planning review section 9.7):
 *
 * - T-W4: a page with `worker-src 'none'` cannot start the Worker. The client falls back to
 *   the main thread (`'blocked'` where the engine throws from `new Worker()`, `'failed'`
 *   where it reports an `error` event) and returns exactly the Node reference responses.
 * - T-W5: under the strict policy `script-src 'self'; worker-src 'self'; connect-src 'self'`
 *   the client runs on the Worker path with zero violations. The policy is also sent with
 *   the Worker script, so it applies inside the Worker. Violations are watched in two ways:
 *   the document's `securitypolicyviolation` events, and `report-uri` reports from both the
 *   document and the Worker. A deliberate violation at the end shows both detectors work.
 */
import { expect, MANIFEST_PATH, test, WORKER_PATH } from './fixtures.ts';
import { comparable, expected, type Request } from './reference.ts';

const REPORT_PATH = '/e2e/csp-report';
const STRICT = `script-src 'self'; worker-src 'self'; connect-src 'self'; report-uri ${REPORT_PATH}`;

const REQUESTS: readonly Request[] = [
  ...['search', 'install', 'cafe', 'notes'].map((q): Request => ({
    kind: 'search',
    request: { q },
  })),
  { kind: 'search', request: { q: 'search', facets: true } },
  { kind: 'suggest', request: { q: 'conf' } },
];

test("T-W4: worker-src 'none' falls back to the main thread with identical results", async ({
  browserName,
  harness,
  page,
  site,
}) => {
  site.fault('/', { headers: { 'content-security-policy': "worker-src 'none'" } });
  await harness.reload();
  const id = await harness.create({ manifestUrl: MANIFEST_PATH });
  await harness.preload(id);
  const state = (await harness.state(id)) as { fallback?: string };
  expect(state).toMatchObject({ status: 'ready', execution: 'main-thread', integrity: 'verified' });
  expect(['blocked', 'failed']).toContain(state.fallback);
  test.info().annotations.push({
    type: 'observed',
    description: `${browserName}: fallback '${String(state.fallback)}'`,
  });
  // The policy was in force: the Worker script was never fetched.
  expect(site.requestsFor(WORKER_PATH)).toHaveLength(0);
  expect(page.workers()).toHaveLength(0);
  expect((await harness.cspViolations()).map((v) => v.directive)).toContain('worker-src');

  const outcomes = [];
  for (const r of REQUESTS) outcomes.push(comparable(await harness.run(id, r.kind, r.request)));
  expect(outcomes).toEqual(await expected(REQUESTS));
});

test('T-W5: a strict CSP keeps the Worker path with zero violations', async ({
  harness,
  page,
  site,
}) => {
  for (const path of ['/', WORKER_PATH]) {
    site.fault(path, { headers: { 'content-security-policy': STRICT } });
  }
  await harness.reload();
  const id = await harness.create({ manifestUrl: MANIFEST_PATH });
  await harness.preload(id);
  expect(await harness.state(id)).toEqual({
    status: 'ready',
    execution: 'worker',
    integrity: 'verified',
  });
  expect(page.workers()).toHaveLength(1);
  const outcomes = [];
  for (const r of REQUESTS) outcomes.push(comparable(await harness.run(id, r.kind, r.request)));
  expect(outcomes).toEqual(await expected(REQUESTS));

  // Reports are sent asynchronously: give them time to arrive before counting none.
  await page.waitForTimeout(1_000);
  expect(await harness.cspViolations()).toEqual([]);
  expect(site.requestsFor(REPORT_PATH)).toHaveLength(0);

  // Control: a request to another origin violates connect-src, and both detectors see it.
  await page.evaluate(async () => {
    await fetch('http://127.0.0.1:9/blocked').catch(() => undefined);
  });
  await expect
    .poll(async () => (await harness.cspViolations()).map((v) => v.directive))
    .toEqual(['connect-src']);
  await expect.poll(() => site.requestsFor(REPORT_PATH).length).toBeGreaterThan(0);
});
