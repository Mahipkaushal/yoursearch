/** The bounded `waitFor` test helper: it waits for a condition, never for a fixed number of turns. */
import { describe, expect, it } from 'vitest';

import { waitFor, WAIT_FOR_TIMEOUT_MS } from './helpers.ts';

describe('waitFor', () => {
  it('resolves at once when the condition already holds', async () => {
    let checks = 0;
    await waitFor(() => {
      checks += 1;
      return true;
    }, 'nothing');
    expect(checks).toBe(1);
  });

  it('waits for a condition that becomes true only after a delay', async () => {
    let done = false;
    setTimeout(() => {
      done = true;
    }, 50);
    const started = Date.now();
    await waitFor(() => done, 'the delayed flag');
    expect(done).toBe(true);
    expect(Date.now() - started).toBeGreaterThanOrEqual(40);
  });

  it('rejects with what it waited for once the bound has passed', async () => {
    await expect(waitFor(() => false, 'a condition that never holds', 30)).rejects.toThrow(
      'timed out after 30 ms waiting for a condition that never holds',
    );
  });

  it('has a default bound far above any real wait', () => {
    expect(WAIT_FOR_TIMEOUT_MS).toBe(5_000);
  });
});
