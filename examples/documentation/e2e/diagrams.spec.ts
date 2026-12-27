/**
 * Mermaid diagrams on examples/documentation (M4 step S9): drawn at build time into static
 * SVG images (scripts/render-diagrams.ts), shown per color scheme, with zoom and a
 * full-screen view (src/Diagram.tsx).
 */
import type { Locator, Page } from '@playwright/test';

import { STRICT_CSP } from '../scripts/serve.ts';
import { expect, test } from './fixtures.ts';

const ARCHITECTURE = '/docs/architecture';

/** The image of the figure that is displayed (the other scheme's is display: none). */
const shown = (figure: Locator): Locator => figure.locator('.diagram-frame img:visible');

async function loaded(image: Locator): Promise<void> {
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0);
}

async function openPage(page: Page, origin: string): Promise<Locator> {
  await page.goto(`${origin}${ARCHITECTURE}`);
  await expect(page.locator('main h1').first()).toHaveText('YourSearch: Architecture');
  return page.locator('main figure.diagram');
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`every diagram is an image of the ${colorScheme} scheme, with its source`, async ({
    page,
    site,
  }) => {
    await page.emulateMedia({ colorScheme });
    const figures = await openPage(page, site.origin);
    // The architecture document has seven Mermaid blocks: flowcharts, state, and sequence.
    await expect(figures).toHaveCount(7);
    for (const figure of await figures.all()) {
      await figure.scrollIntoViewIfNeeded();
      const image = shown(figure);
      await expect(image).toHaveCount(1);
      await expect(image).toHaveAttribute(
        'src',
        new RegExp(`^(?:/yoursearch)?/diagrams/[0-9a-f]{16}-${colorScheme}\\.svg$`),
      );
      await expect(image).toHaveAttribute('alt', /, described by its Mermaid source below$/);
      await loaded(image);
      await expect(figure.locator('details summary')).toHaveText('Diagram source (Mermaid)');
    }
    await expect(figures.locator('pre code').first()).toContainText('flowchart');
    expect(site.problems).toEqual([]);
  });
}

test('zoom in, zoom out, and fit change the drawn size', async ({ page, site }) => {
  const figure = (await openPage(page, site.origin)).first();
  const image = shown(figure);
  await loaded(image);
  const width = async (): Promise<number> => Number(await image.getAttribute('width'));
  const natural = await width();
  const level = figure.locator(':scope > .diagram-toolbar .diagram-zoom');
  await expect(level).toHaveText('100%');

  await figure.getByRole('button', { name: 'Zoom in' }).click();
  await expect(level).toHaveText('125%');
  expect(await width()).toBe(Math.round(natural * 1.25));
  await figure.getByRole('button', { name: 'Zoom out' }).click();
  await figure.getByRole('button', { name: 'Zoom out' }).click();
  await expect(level).toHaveText('80%');

  // Fit: the whole diagram within the frame, never larger than drawn.
  await figure.getByRole('button', { name: 'Fit to width' }).click();
  const frame = await figure.locator('.diagram-frame').evaluate((element) => element.clientWidth);
  expect(await width()).toBeLessThanOrEqual(frame);
  expect(site.problems).toEqual([]);
});

test('full screen: from the button by keyboard, and by a click; Escape returns focus', async ({
  page,
  site,
}) => {
  const figure = (await openPage(page, site.origin)).first();
  await loaded(shown(figure));
  const button = figure.getByRole('button', { name: 'Full screen' });
  const dialog = page.getByRole('dialog', { name: 'Flowchart' });

  await button.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  const big = dialog.locator('img:visible');
  await loaded(big);
  // Fitted to the screen: within the viewport.
  const box = await big.boundingBox();
  const viewport = page.viewportSize();
  expect(box?.width).toBeLessThanOrEqual(viewport?.width ?? 0);
  await dialog.getByRole('button', { name: 'Zoom in' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();

  await shown(figure).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Close full screen' }).click();
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();
  expect(site.problems).toEqual([]);
});

test.describe('under the strict CSP', () => {
  test.use({ csp: STRICT_CSP });

  test('the diagram images load with zero violations', async ({ page, site }) => {
    const figures = await openPage(page, site.origin);
    for (const figure of await figures.all()) {
      await figure.scrollIntoViewIfNeeded();
      await loaded(shown(figure));
    }
    await shown(figures.first()).click();
    await loaded(page.getByRole('dialog').locator('img:visible'));
    expect(await page.evaluate(() => window.cspViolations)).toEqual([]);
    expect(site.problems).toEqual([]);
  });
});
