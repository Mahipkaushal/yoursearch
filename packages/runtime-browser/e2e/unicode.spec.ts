/**
 * The Unicode boundary (T-P4; planning review risk R4): an informative record, not a gate.
 *
 * The analyzer splits text on Unicode properties (`\p{L}`, `\p{N}`) and normalizes with
 * NFKC, so an engine whose Unicode tables predate a character treats it differently: an
 * unassigned code point is not a letter and splits a token. Each query joins two fixture
 * words with one character from a recent Unicode version (`search<char>tips`): where the
 * character is a letter the query is one unknown token, where it is not the query matches
 * the "search tips" post. The test records, per engine, whether the character is a letter on
 * the main thread and in Node, and whether the main-thread and Worker responses equal the
 * Node reference. Differences are reported as annotations and in the attached JSON; only a
 * failure to run the queries fails the test.
 */
import { expect, MODES, test } from './fixtures.ts';
import { comparable, expected, type Request } from './reference.ts';

/**
 * Characters by the Unicode version that assigned them. Controls: é (a letter everywhere) and
 * U+0378, unassigned in every version, so it splits the query in every engine.
 */
const CHARACTERS = [
  { codePoint: 0xe9, unicode: '1.1' },
  { codePoint: 0x378, unicode: 'unassigned' },
  { codePoint: 0x1e4d0, unicode: '15.0' }, // NAG MUNDARI LETTER O
  { codePoint: 0x2ebf0, unicode: '15.1' }, // CJK UNIFIED IDEOGRAPH-2EBF0
  { codePoint: 0x16100, unicode: '16.0' }, // GURUNG KHEMA LETTER A
  { codePoint: 0x10940, unicode: '17.0' }, // SIDETIC LETTER N01
  { codePoint: 0x11db0, unicode: '17.0' }, // TOLONG SIKI LETTER I
] as const;

const isLetter = (codePoint: number): boolean => /\p{L}/u.test(String.fromCodePoint(codePoint));
const label = (codePoint: number): string =>
  `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`;

test('T-P4: Unicode boundary record (informative)', async ({ browserName, harness, page }) => {
  const requests = CHARACTERS.map(({ codePoint }): Request => ({
    kind: 'search',
    request: { q: `search${String.fromCodePoint(codePoint)}tips` },
  }));
  const reference = await expected(requests);
  const pageLetters = await page.evaluate(
    (points) => points.map((p) => /\p{L}/u.test(String.fromCodePoint(p))),
    CHARACTERS.map((c) => c.codePoint),
  );

  const results: Record<string, boolean[]> = {};
  for (const mode of MODES) {
    const id = await harness.create(mode.spec);
    await harness.preload(id);
    const equal: boolean[] = [];
    for (const [i, r] of requests.entries()) {
      const outcome = await harness.run(id, r.kind, r.request);
      // Running the query is the only gate: every response must be a response.
      expect(outcome.ok, `${mode.name} ${label(CHARACTERS[i]?.codePoint ?? 0)}`).toBe(true);
      equal.push(JSON.stringify(comparable(outcome)) === JSON.stringify(reference[i]));
    }
    results[mode.name] = equal;
  }

  const record = CHARACTERS.map((c, i) => {
    const ref = reference[i];
    const hits = ref?.ok === true ? (ref.value as { results: unknown[] }).results.length : -1;
    return {
      character: label(c.codePoint),
      unicode: c.unicode,
      letterInNode: isLetter(c.codePoint),
      letterInPage: pageLetters[i],
      nodeResults: hits,
      workerEqualsNode: results.worker?.[i],
      mainThreadEqualsNode: results['main-thread']?.[i],
    };
  });
  await test.info().attach(`unicode-boundary-${browserName}.json`, {
    body: JSON.stringify({ browser: browserName, node: process.versions, record }, null, 2),
    contentType: 'application/json',
  });
  for (const row of record) {
    const differs =
      row.letterInNode !== row.letterInPage ||
      row.workerEqualsNode !== true ||
      row.mainThreadEqualsNode !== true;
    test.info().annotations.push({
      type: differs ? 'unicode-boundary: differs' : 'unicode-boundary',
      description: `${row.character} (Unicode ${row.unicode}): Node results ${String(row.nodeResults)}; letter in Node ${String(row.letterInNode)}, in ${browserName} ${String(row.letterInPage)}; Worker = Node ${String(row.workerEqualsNode)}, main thread = Node ${String(row.mainThreadEqualsNode)}`,
    });
  }
});
