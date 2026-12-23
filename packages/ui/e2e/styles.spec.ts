/**
 * Styles and accessibility automation (M4 planning review sections 7, 8.4, and 11.4), on the
 * harness pages with the default styles (base.css and theme.css), or base.css alone:
 *
 * - A-1: axe with the WCAG 2.0, 2.1, and 2.2 A and AA tags in every state (closed, open and
 *   empty, results, active option, filters, no results, loading, error, inline, and every
 *   result loaded with the listbox scrolling), in the light and the dark scheme, and with
 *   `data-ys-theme` forcing a scheme.
 * - A-2: ARIA snapshots of the combobox, listbox, dialog, and filters.
 * - A-3: targets of at least 24 by 24 CSS px (WCAG 2.5.8).
 * - A-4: reduced motion: no transition or animation.
 * - A-5: forced colors: system colors for the active option, highlights, and focus (only in
 *   engines that emulate forced-colors).
 * - A-6: a visible focus indicator on every interactive element.
 * - base.css: the inline popup overlays (expanding it moves nothing), visually hidden text,
 *   `hidden` honoured; the active option and the input are never obscured (WCAG 2.4.11).
 * - F-13: the results list is never a Tab stop, short or scrolling, in the dialog and inline
 *   (Chromium and Firefox make a scrolling element keyboard-focusable); Tab moves past it to
 *   the next control, and the arrow keys still move the active option from the input.
 *
 * Zero axe violations is not WCAG conformance (revision 2): axe checks some criteria, in the
 * states tested. The manual checklist of section 8.6 remains mandatory.
 */
import { AxeBuilder } from '@axe-core/playwright';
import type { Locator } from '@playwright/test';

import { expect, INDEX_PATH, releaseWhenHeld, test, type UiHarness } from './fixtures.ts';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

/** axe on the whole page: no violations, reported with the failing selectors. */
async function expectNoViolations(app: UiHarness, state: string): Promise<void> {
  const results = await new AxeBuilder({ page: app.page }).withTags(WCAG_TAGS).analyze();
  const violations = results.violations.map((violation) => ({
    rule: violation.id,
    nodes: violation.nodes.map((node) => node.target.join(' ')),
  }));
  expect(violations, `axe violations: ${state}`).toEqual([]);
}

const triggerOf = (app: UiHarness): Locator => app.page.getByRole('button', { name: /^Search/ });
const dialogOf = (app: UiHarness): Locator => app.page.getByRole('dialog', { name: 'Search' });

async function openDialog(app: UiHarness): Promise<void> {
  await app.mount({ scenario: 'dialog', strict: false });
  await triggerOf(app).click();
  await expect(app.input()).toBeFocused();
}

/** The listbox's "searching or loading" flag (aria-busy), from the controller. */
const busy = (app: UiHarness): Locator => app.page.locator('[role="listbox"][aria-busy="true"]');

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`A-1 axe, ${colorScheme} scheme`, () => {
    test.use({ colorScheme });
    // Each state runs axe over the whole page. In Firefox, under parallel load, the six
    // states of the first test take up to 30 s: these tests get three times the timeout.
    test.slow();

    test('dialog: closed, open and empty, results, active option, filters, no results', async ({
      app,
    }) => {
      await app.mount({ scenario: 'dialog', strict: false });
      await expect(triggerOf(app).locator('kbd')).toBeVisible();
      await expectNoViolations(app, 'closed');
      await triggerOf(app).click();
      await expect(dialogOf(app)).toBeVisible();
      await expectNoViolations(app, 'open and empty');
      await app.input().pressSequentially('worker');
      await app.searched('worker');
      await expect(app.options()).toHaveCount(10);
      await expect(busy(app)).toHaveCount(0);
      await expectNoViolations(app, 'results');
      await app.input().press('ArrowDown');
      await expect(app.options().first()).toHaveAttribute('aria-selected', 'true');
      await expectNoViolations(app, 'active option');
      await app.page.getByRole('checkbox', { name: 'doc (25)' }).check();
      await expect(app.page.getByRole('checkbox', { name: 'doc (25)' })).toBeChecked();
      await expect(busy(app)).toHaveCount(0);
      await expectNoViolations(app, 'filters');
      await app.input().fill('zzzz');
      await expect(app.page.locator('.ys-empty')).toBeVisible();
      await expectNoViolations(app, 'no results');
    });

    test('dialog: loading', async ({ app, site }) => {
      site.fault(INDEX_PATH, { hold: true });
      await openDialog(app);
      await app.input().pressSequentially('worker');
      await expect(app.page.getByRole('status')).toHaveText('Loading search');
      await expect(busy(app)).toHaveCount(1);
      await expectNoViolations(app, 'loading');
      await releaseWhenHeld(site, INDEX_PATH);
      await expect(app.options()).toHaveCount(10);
    });

    test('dialog: error with retry', async ({ app, site }) => {
      site.fault(INDEX_PATH, { status: 404 });
      await openDialog(app);
      await app.input().pressSequentially('worker');
      await expect(app.page.getByRole('button', { name: 'Try again' })).toBeVisible();
      await expectNoViolations(app, 'error');
    });

    // Every result on one page: no "Load more" button, so nothing in the panel takes focus.
    // The list itself must be the scroll container (the combobox's popup), not the panel.
    test('every result loaded: the listbox scrolls, the panel does not', async ({ app }) => {
      const scrolls = (selector: string): Promise<boolean> =>
        app.page
          .locator(selector)
          .evaluate((element) => element.scrollHeight > element.clientHeight + 1);
      for (const scenario of ['dialog', 'inline'] as const) {
        await app.mount({ scenario, strict: false, pageSize: 50 });
        if (scenario === 'dialog') await triggerOf(app).click();
        else await app.input().click();
        await app.input().pressSequentially('worker');
        await app.searched('worker');
        await expect(app.options()).toHaveCount(50);
        await expect(busy(app)).toHaveCount(0);
        await expect(app.page.locator('.ys-more')).toHaveCount(0);
        expect(await scrolls('[role="listbox"]'), `${scenario}: the listbox scrolls`).toBe(true);
        expect(await scrolls('.ys-results-panel'), `${scenario}: the panel scrolls`).toBe(false);
        await app.input().press('ArrowUp');
        await expect(app.options().last()).toHaveAttribute('aria-selected', 'true');
        await expect(app.options().last()).toBeInViewport();
        await expectNoViolations(app, `${scenario}: every result loaded`);
        await app.unmount();
      }
    });

    test('inline: expanded with an active option, then collapsed', async ({ app }) => {
      await app.mount({ scenario: 'inline', strict: false });
      await app.input().click();
      await app.input().pressSequentially('worker');
      await app.searched('worker');
      await expect(app.options()).toHaveCount(10);
      await app.input().press('ArrowDown');
      await expect(app.options().first()).toHaveAttribute('aria-selected', 'true');
      await expect(busy(app)).toHaveCount(0);
      await expectNoViolations(app, 'inline expanded');
      await app.input().press('Escape');
      await expect(app.input()).toHaveAttribute('aria-expanded', 'false');
      await expectNoViolations(app, 'inline collapsed');
    });
  });
}

test.describe('A-1 data-ys-theme forces a scheme', () => {
  const background = (app: UiHarness): Promise<string> =>
    dialogOf(app).evaluate((element) => getComputedStyle(element).backgroundColor);

  test('dark on the root under a light preference', async ({ app }) => {
    await app.page.emulateMedia({ colorScheme: 'light' });
    await app.page.evaluate(() => {
      document.documentElement.dataset.ysTheme = 'dark';
    });
    await openDialog(app);
    await app.input().pressSequentially('worker');
    await app.searched('worker');
    await expect(app.options()).toHaveCount(10);
    await app.input().press('ArrowDown');
    expect(await background(app)).toBe('rgb(21, 27, 35)');
    expect(await app.input().evaluate((element) => getComputedStyle(element).colorScheme)).toBe(
      'dark',
    );
    await expectNoViolations(app, 'forced dark');
  });

  test('light on a container under a dark preference', async ({ app }) => {
    await app.page.emulateMedia({ colorScheme: 'dark' });
    await app.page.evaluate(() => {
      document.body.dataset.ysTheme = 'light';
    });
    await openDialog(app);
    expect(await background(app)).toBe('rgb(255, 255, 255)');
    await expectNoViolations(app, 'forced light');
  });
});

test.describe('A-2 ARIA snapshots', () => {
  test('dialog: open and empty, then results with filters and an active option', async ({
    app,
  }) => {
    await openDialog(app);
    await expect(dialogOf(app)).toMatchAriaSnapshot(`
      - dialog "Search":
        - heading "Search" [level=2]
        - combobox "Search" [expanded=false]
        - status
        - listbox "Search results"
        - button "Close"
    `);
    await app.input().pressSequentially('worker');
    await app.searched('worker');
    await expect(app.options()).toHaveCount(10);
    await app.input().press('ArrowDown');
    await expect(dialogOf(app)).toMatchAriaSnapshot(`
      - dialog "Search":
        - heading "Search" [level=2]
        - combobox "Search" [expanded]: worker
        - button "Clear search"
        - status
        - group "Type":
          - checkbox "doc (25)" [checked=false]
          - checkbox "guide (25)" [checked=false]
        - group "Tags":
          - checkbox "beta (33)" [checked=false]
          - checkbox "alpha (17)" [checked=false]
        - button "Clear filters" [disabled]
        - listbox "Search results":
          - option "Worker topic 0" [selected]
          - option "Worker topic 1" [selected=false]
        - button "Load more results"
        - button "Close"
    `);
    await app.page.getByRole('checkbox', { name: 'doc (25)' }).check();
    await expect(app.page.getByRole('group', { name: 'Type' })).toMatchAriaSnapshot(`
      - group "Type":
        - checkbox "doc (25)" [checked]
        - checkbox "guide (25)" [checked=false]
    `);
    await expect(app.page.getByRole('button', { name: 'Clear filters' })).toMatchAriaSnapshot(
      `- button "Clear filters" [disabled=false]`,
    );
  });

  test('inline: the combobox collapsed and expanded; the listbox hidden when collapsed', async ({
    app,
  }) => {
    await app.mount({ scenario: 'inline', strict: false });
    const root = app.page.locator('#app');
    await expect(root).toMatchAriaSnapshot(`
      - combobox "Search" [expanded=false]
      - status
    `);
    await app.input().click();
    await app.input().pressSequentially('worker');
    await expect(app.options()).toHaveCount(10);
    await expect(root).toMatchAriaSnapshot(`
      - combobox "Search" [expanded]: worker
      - button "Clear search"
      - status
      - listbox "Search results":
        - option "Worker topic 0" [selected=false]
      - button "Load more results"
    `);
    await app.input().press('Escape');
    await expect(app.page.getByRole('listbox')).toHaveCount(0);
  });
});

test.describe('A-3 target sizes', () => {
  /** The boxes smaller than 24 by 24 CSS px, by accessible name or class. */
  const small = (targets: Locator): Promise<string[]> =>
    targets.evaluateAll((elements) =>
      elements
        .map((element) => ({ element, box: element.getBoundingClientRect() }))
        .filter(({ box }) => box.width < 24 || box.height < 24)
        .map(
          ({ element, box }) =>
            `${element.getAttribute('aria-label') ?? element.getAttribute('class')} ${String(box.width)}x${String(box.height)}`,
        ),
    );

  test('options, buttons, and filter labels are at least 24 by 24 px', async ({ app, site }) => {
    await app.mount({ scenario: 'dialog', strict: false });
    expect(await small(triggerOf(app))).toEqual([]);
    await triggerOf(app).click();
    await app.input().pressSequentially('worker');
    await expect(app.options()).toHaveCount(10);
    const targets = app.page.locator('[role="option"], dialog button, .ys-filter-option');
    // 10 options, 4 filter values, clear search, clear filters, load more, close.
    await expect(targets).toHaveCount(18);
    expect(await small(targets)).toEqual([]);
    // The retry button, in the error state.
    site.fault(INDEX_PATH, { status: 404 });
    await app.open('/');
    await openDialog(app);
    await app.input().pressSequentially('worker');
    const retry = app.page.getByRole('button', { name: 'Try again' });
    await expect(retry).toBeVisible();
    expect(await small(retry)).toEqual([]);
  });
});

test.describe('A-4 reduced motion', () => {
  /** The transition durations of the interactive elements, and the busy bar's animation. */
  async function motion(app: UiHarness, site: { release(path: string): void }) {
    site.release(INDEX_PATH);
    const durations = await app.page
      .locator('.ys-input, .ys-clear, .ys-more, .ys-filter-option, .ys-dialog-close')
      .evaluateAll((elements) => [
        ...new Set(elements.map((element) => getComputedStyle(element).transitionDuration)),
      ]);
    return durations;
  }

  for (const reducedMotion of ['reduce', 'no-preference'] as const) {
    test(`prefers-reduced-motion: ${reducedMotion}`, async ({ app, site }) => {
      await app.page.emulateMedia({ reducedMotion });
      site.fault(INDEX_PATH, { hold: true });
      await openDialog(app);
      await app.input().pressSequentially('worker');
      await expect(busy(app)).toHaveCount(1);
      const animation = await busy(app).evaluate(
        (element) => getComputedStyle(element, '::before').animationName,
      );
      await releaseWhenHeld(site, INDEX_PATH);
      await expect(app.options()).toHaveCount(10);
      const durations = await motion(app, site);
      // Without the preference the same checks see motion: they can fail.
      if (reducedMotion === 'reduce') {
        expect(durations).toEqual(['0s']);
        expect(animation).toBe('none');
      } else {
        expect(durations).toEqual(['0.12s']);
        expect(animation).toBe('ys-busy');
      }
    });
  }
});

test('A-5: forced colors use system colors for the active option, highlights, and focus', async ({
  app,
}) => {
  await app.page.emulateMedia({ forcedColors: 'active' });
  const emulated = await app.page.evaluate(() => matchMedia('(forced-colors: active)').matches);
  test.skip(!emulated, 'this engine does not emulate forced-colors');
  await openDialog(app);
  await app.input().pressSequentially('worker');
  await app.searched('worker');
  await expect(app.options()).toHaveCount(10);
  await app.input().press('ArrowDown');
  const system = (color: string): Promise<string> =>
    app.page.evaluate((value) => {
      const probe = document.createElement('span');
      probe.style.color = value;
      document.body.append(probe);
      const resolved = getComputedStyle(probe).color;
      probe.remove();
      return resolved;
    }, color);
  const style = (locator: Locator, property: 'backgroundColor' | 'color') =>
    locator.evaluate((element, name) => getComputedStyle(element)[name], property);
  // The row of the active option paints the state.
  const rows = app.page.locator('.ys-result');
  const active = rows.first();
  expect(await style(active, 'backgroundColor')).toBe(await system('Highlight'));
  expect(await style(active, 'color')).toBe(await system('HighlightText'));
  expect(await style(rows.nth(1), 'backgroundColor')).not.toBe(await system('Highlight'));
  const mark = app.options().nth(1).locator('mark').first();
  const markSupported = await app.page.evaluate(() => CSS.supports('color', 'Mark'));
  if (markSupported) {
    expect(await style(mark, 'backgroundColor')).toBe(await system('Mark'));
  }
  // The focused input (a text field always matches :focus-visible) keeps its outline.
  await expect(app.input()).toBeFocused();
  const outline = await app.input().evaluate((element) => {
    const computed = getComputedStyle(element);
    return { style: computed.outlineStyle, width: computed.outlineWidth };
  });
  expect(outline).toEqual({ style: 'solid', width: '2px' });
});

test('A-6: every interactive element shows a focus indicator', async ({ app }) => {
  await app.mount({ scenario: 'dialog', strict: false });
  const missing: string[] = [];
  /** Focus `target` (keyboard was the last input, so it matches :focus-visible); check it. */
  const check = async (target: Locator, focus: boolean): Promise<void> => {
    if (focus) await target.focus();
    await expect(target).toBeFocused();
    const indicator = await target.evaluate((element) => {
      const computed = getComputedStyle(element);
      return {
        visible: element.matches(':focus-visible'),
        outline: computed.outlineStyle !== 'none' && parseFloat(computed.outlineWidth) >= 2,
        name: element.getAttribute('aria-label') ?? element.getAttribute('class'),
      };
    });
    if (!indicator.visible || !indicator.outline) missing.push(JSON.stringify(indicator));
  };
  const unrelated = app.page.getByTestId('unrelated');
  await unrelated.focus();
  await unrelated.press('Tab');
  // The trigger, before the modal dialog makes the page behind it inert.
  await check(triggerOf(app), false);
  await app.page.keyboard.press('Enter');
  await check(app.input(), false);
  await app.input().pressSequentially('worker');
  await expect(app.options()).toHaveCount(10);
  for (const target of [
    app.page.getByRole('button', { name: 'Clear search' }),
    app.page.getByRole('checkbox', { name: 'doc (25)' }),
    app.page.getByRole('button', { name: 'Clear filters' }),
    app.page.getByRole('button', { name: 'Load more results' }),
    app.page.getByRole('button', { name: 'Close' }),
  ]) {
    await check(target, true);
  }
  expect(missing).toEqual([]);
});

test.describe('base.css', () => {
  test('the inline popup overlays: expanding and collapsing it moves nothing', async ({ app }) => {
    await app.mount({ scenario: 'inline', strict: false });
    await app.input().click();
    await app.input().pressSequentially('worker');
    await expect(app.options()).toHaveCount(10);
    const filters = app.page.locator('.ys-filters');
    const expanded = await filters.boundingBox();
    const input = await app.input().boundingBox();
    const panel = await app.page.locator('.ys-results-panel').boundingBox();
    // Under the input, as wide as the common parent of the search box and the results.
    expect(panel?.y).toBeGreaterThanOrEqual((input?.y ?? 0) + (input?.height ?? 0));
    expect(panel?.width).toBe(
      await app.page.locator('#app').evaluate((element) => element.clientWidth),
    );
    await app.input().press('Escape');
    await expect(app.page.locator('.ys-results-panel')).toBeHidden();
    expect(await filters.boundingBox()).toEqual(expanded);
  });

  test('with base.css only: hidden text, the overlay, and no theme', async ({ app }) => {
    await app.open('/base-only');
    await app.mount({ scenario: 'inline', strict: false });
    await app.input().click();
    await app.input().pressSequentially('worker');
    await expect(app.options()).toHaveCount(10);
    const box = (selector: string) => app.page.locator(selector).boundingBox();
    // The label and the status region are read, not seen.
    expect(await box('.ys-label')).toMatchObject({ width: 1, height: 1 });
    expect(await box('.ys-status')).toMatchObject({ width: 1, height: 1 });
    await expect(app.page.getByRole('status')).toHaveText('50 results for "worker"');
    const panel = await app.page.locator('.ys-results-panel').evaluate((element) => {
      const computed = getComputedStyle(element);
      return { position: computed.position, background: computed.backgroundColor };
    });
    expect(panel).toEqual({ position: 'absolute', background: 'rgba(0, 0, 0, 0)' });
    await app.input().press('Escape');
    await expect(app.page.locator('.ys-results-panel')).toBeHidden();
  });

  test.describe('WCAG 2.4.11 focus not obscured', () => {
    test.use({ viewport: { width: 800, height: 480 } });

    test('the active option is inside the scrolled panel; the input stays uncovered', async ({
      app,
    }) => {
      await openDialog(app);
      await app.input().pressSequentially('worker');
      await app.searched('worker');
      await expect(app.options()).toHaveCount(10);
      const panel = app.page.locator('.ys-results-panel');
      for (const key of ['ArrowUp', 'ArrowDown'] as const) {
        // ArrowUp wraps to the last option, ArrowDown back to the first.
        await app.input().press(key);
        const active = app.page.locator('[role="option"][aria-selected="true"]');
        const option = await active.boundingBox();
        const area = await panel.boundingBox();
        expect(option?.y).toBeGreaterThanOrEqual((area?.y ?? 0) - 1);
        expect((option?.y ?? 0) + (option?.height ?? 0)).toBeLessThanOrEqual(
          (area?.y ?? 0) + (area?.height ?? 0) + 1,
        );
      }
      const uncovered = await app.input().evaluate((element) => {
        const box = element.getBoundingClientRect();
        return (
          document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === element
        );
      });
      expect(uncovered).toBe(true);
    });
  });
});

/**
 * Press Tab until focus is back in the input (or `limit` presses), and name each stop: its
 * role if it has one, else its first class, else its tag.
 */
async function tabStops(app: UiHarness, limit = 30): Promise<string[]> {
  const stops: string[] = [];
  for (let press = 0; press < limit; press++) {
    await app.page.keyboard.press('Tab');
    const stop = await app.page.evaluate(() => {
      const element = document.activeElement;
      if (element === null || element === document.body) return 'body';
      return element.getAttribute('role') ?? element.classList[0] ?? element.tagName.toLowerCase();
    });
    if (stop === 'combobox') break;
    stops.push(stop);
  }
  return stops;
}

/** The arrow keys move the active option while focus stays in the input. */
async function arrowsStillWork(app: UiHarness): Promise<void> {
  await app.input().focus();
  const id = async (index: number): Promise<string> =>
    (await app.options().nth(index).getAttribute('id')) ?? '';
  await app.input().press('ArrowDown');
  await expect(app.input()).toHaveAttribute('aria-activedescendant', await id(0));
  if ((await app.options().count()) > 1) {
    await app.input().press('ArrowDown');
    await expect(app.input()).toHaveAttribute('aria-activedescendant', await id(1));
    await app.input().press('ArrowUp');
    await expect(app.input()).toHaveAttribute('aria-activedescendant', await id(0));
  }
  await expect(app.input()).toBeFocused();
}

const listScrolls = (app: UiHarness): Promise<boolean> =>
  app.page
    .locator('[role="listbox"]')
    .evaluate((element) => element.scrollHeight > element.clientHeight + 1);

test.describe('F-13: the results list is not a Tab stop', () => {
  const cases = [
    {
      name: 'short (one result)',
      query: 'markup',
      pageSize: 10,
      count: 1,
      scrolls: false,
      more: false,
    },
    {
      name: 'long, every result loaded',
      query: 'worker',
      pageSize: 50,
      count: 50,
      scrolls: true,
      more: false,
    },
    {
      name: 'long, with Load more',
      query: 'worker',
      pageSize: 10,
      count: 10,
      scrolls: true,
      more: true,
    },
  ] as const;

  for (const item of cases) {
    test(`dialog, ${item.name}: Tab moves past the list; the arrows still work`, async ({
      app,
    }) => {
      await app.mount({ scenario: 'dialog', strict: false, pageSize: item.pageSize });
      await triggerOf(app).click();
      await app.input().pressSequentially(item.query);
      await app.searched(item.query);
      await expect(app.options()).toHaveCount(item.count);
      await expect(busy(app)).toHaveCount(0);
      await expect(app.page.locator('.ys-more')).toHaveCount(item.more ? 1 : 0);
      expect(await listScrolls(app), 'the list scrolls').toBe(item.scrolls);
      await expect(app.page.locator('[role="listbox"]')).toHaveAttribute('tabindex', '-1');

      const stops = await tabStops(app);
      expect(stops, 'no stop on the list').not.toContain('listbox');
      // After the filters, the next control: Load more if shown, else Close.
      const afterFilters = stops[stops.indexOf('ys-filters-clear') + 1];
      expect(afterFilters).toBe(item.more ? 'ys-more' : 'ys-dialog-close');
      await arrowsStillWork(app);
    });
  }

  test('inline, long: Tab from the input never lands on the list; the arrows still work', async ({
    app,
  }) => {
    await app.mount({ scenario: 'inline', strict: false });
    await app.input().click();
    await app.input().pressSequentially('worker');
    await app.searched('worker');
    await expect(app.options()).toHaveCount(10);
    expect(await listScrolls(app), 'the list scrolls').toBe(true);
    await expect(app.page.locator('[role="listbox"]')).toHaveAttribute('tabindex', '-1');
    const stops = await tabStops(app, 4);
    expect(stops, 'no stop on the list').not.toContain('listbox');
    expect(stops[0]).toBe('ys-clear');
    await arrowsStillWork(app);
  });
});
