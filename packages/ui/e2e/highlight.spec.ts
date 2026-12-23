/**
 * Highlight in real browsers (M4 planning review section 11.3, the Highlight part of R-8):
 * text that resembles markup is rendered as text, and each merged range is one <mark>.
 */
import { expect, test } from './fixtures.ts';

test('R-8: Highlight renders markup-like text as text, one <mark> per merged range', async ({
  app,
  page,
}) => {
  const text = '<img src=x onerror="window.pwned=1"> and <script>window.pwned=2</script> done';
  await app.mount({
    scenario: 'highlight',
    strict: false,
    text,
    ranges: [
      [0, 4],
      [2, 8], // overlaps the first
      [41, 48], // "<script"
      [70, 70], // empty
    ],
  });
  const span = page.locator('#app > span.probe');
  await expect(span).toHaveText(text);
  await expect(span.locator('mark.ys-highlight')).toHaveText(['<img src', '<script']);
  // Only the <mark> elements are elements: nothing was parsed as HTML.
  expect(await span.locator('*').count()).toBe(2);
  await expect(page.locator('img, script:not([type="module"])')).toHaveCount(0);
  expect(await page.evaluate(() => 'pwned' in window)).toBe(false);
  expect(app.problems).toEqual([]);
});
