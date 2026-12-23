/**
 * The useSearchClient contract (M4 planning review section 6.2, R-16), with and without
 * StrictMode, in every browser and in the React 18.3 lane (R-15, tag `@react-18`). The
 * harness logs every render and commit with the client it saw, every factory and destroy()
 * call, and every search that reached a client (e2e/page/harness.tsx).
 */
import { expect, MANIFEST_PATH, test, type LogEntry } from './fixtures.ts';

const of = <T extends LogEntry['type']>(log: readonly LogEntry[], type: T) =>
  log.filter((entry): entry is LogEntry & { readonly type: T } => entry.type === type);

const clientsOf = (log: readonly LogEntry[], type: 'factory' | 'destroy'): number[] =>
  of(log, type).map((e) => e.client);

for (const strict of [false, true]) {
  const mode = strict ? 'StrictMode' : 'no StrictMode';

  test.describe(`R-16 useSearchClient, ${mode}`, { tag: '@react-18' }, () => {
    test('(a) the factory runs after mount, never during render; the first render sees null', async ({
      app,
    }) => {
      await app.mount({ scenario: 'search', strict });
      await expect
        .poll(async () => clientsOf(await app.log(), 'factory').length)
        .toBeGreaterThan(0);
      const log = await app.log();
      expect(log[0]).toEqual({ type: 'render', client: null });
      // Before every factory call, the last render was committed: it ran in an effect.
      for (const [index, entry] of log.entries()) {
        if (entry.type !== 'factory') continue;
        const previous = log
          .slice(0, index)
          .reverse()
          .find((e) => e.type === 'render' || e.type === 'commit');
        expect(previous?.type, `factory call ${String(entry.client)}`).toBe('commit');
      }
      expect(app.problems).toEqual([]);
    });

    test('(b) 20 re-renders with a new inline factory create and destroy nothing', async ({
      app,
    }) => {
      await app.mount({ scenario: 'search', strict });
      await expect.poll(async () => (await app.log()).at(-1)?.type).toBe('commit');
      const before = await app.log();
      await app.rerender(20);
      const after = await app.log();
      expect(after.length).toBeGreaterThan(before.length);
      expect(clientsOf(after, 'factory')).toEqual(clientsOf(before, 'factory'));
      expect(clientsOf(after, 'destroy')).toEqual(clientsOf(before, 'destroy'));
      expect(app.problems).toEqual([]);
    });

    test('(d) unmount destroys the live client exactly once', async ({ app }) => {
      await app.mount({ scenario: 'search', strict });
      await expect.poll(() => app.live()).toHaveLength(1);
      const [client] = await app.live();
      await app.unmount();
      const log = await app.log();
      expect(clientsOf(log, 'destroy').filter((id) => id === client)).toEqual([client]);
      expect(await app.live()).toEqual([]);
      expect(app.problems).toEqual([]);
    });

    test('(e) a new key creates a new client and destroys the old one', async ({ app }) => {
      await app.mount({ scenario: 'search', strict });
      await expect.poll(() => app.live()).toHaveLength(1);
      const [old] = await app.live();
      await app.remount();
      await expect.poll(() => app.live()).toHaveLength(1);
      const [next] = await app.live();
      expect(next).not.toBe(old);
      const log = await app.log();
      expect(clientsOf(log, 'destroy').filter((id) => id === old)).toEqual([old]);
      // The old client is destroyed before the new one is created.
      const destroyed = log.findIndex((e) => e.type === 'destroy' && e.client === old);
      const created = log.findIndex((e) => e.type === 'factory' && e.client === next);
      expect(destroyed).toBeLessThan(created);
      expect(app.problems).toEqual([]);
    });

    test('(f) a factory that throws reaches the error boundary', async ({ app }) => {
      await app.mount({ scenario: 'search', strict, throws: true });
      await expect(app.page.getByTestId('boundary')).toHaveText('factory failed');
      const log = await app.log();
      expect(clientsOf(log, 'factory')).toEqual([]);
      expect(of(log, 'boundary').map((e) => e.message)).toContain('factory failed');
    });
  });
}

test(
  'R-16 (c) StrictMode: set up, clean up, set up again',
  { tag: '@react-18' },
  async ({ app, page, site }) => {
    await app.mount({ scenario: 'search', strict: true, query: 'worker' });
    await expect(app.state).toHaveAttribute('data-status', 'ready');
    const log = await app.log();

    // Two factory calls; the first client is destroyed exactly once, before the second exists.
    expect(clientsOf(log, 'factory')).toEqual([1, 2]);
    expect(clientsOf(log, 'destroy')).toEqual([1]);
    const destroyed = log.findIndex((e) => e.type === 'destroy' && e.client === 1);
    expect(destroyed).toBeLessThan(log.findIndex((e) => e.type === 'factory' && e.client === 2));
    // No render committed after the destruction sees the first client.
    expect(log.slice(destroyed).some((e) => e.type === 'commit' && e.client === 1)).toBe(false);

    // The first client never did anything: no preload, no search, no network request.
    expect(log.some((e) => (e.type === 'search' || e.type === 'preload') && e.client === 1)).toBe(
      false,
    );
    expect(site.requestsFor(MANIFEST_PATH)).toHaveLength(1);
    await expect.poll(() => page.workers().length).toBe(1);
    expect(app.problems).toEqual([]);
  },
);
