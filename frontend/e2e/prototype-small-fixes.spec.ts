import { expect, test, type Page, type ViewportSize } from '@playwright/test';
import { designs, showDesign } from './designs';
import { laptop, monitor, phone, screens, tabletLandscape, tabletPortrait } from './screens';

const painted = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });

async function open(page: Page, route: string, screen: ViewportSize) {
  await page.setViewportSize(screen);
  await page.goto(`/prototype.html#/${route}`);
  await expect(page.locator('main:visible')).toBeVisible();
  await painted(page);
}

async function resize(page: Page, screen: ViewportSize) {
  await page.setViewportSize(screen);
  await painted(page);
}

test('the project control in the bottom bar is never cut off', async ({ page }) => {
  await open(page, 'sessions/active', phone);
  for (const screen of screens) {
    const { width } = screen;
    await resize(page, screen);
    const fit = await page.evaluate(() => {
      const bar = document.querySelector('.workspace-tools');
      const box = bar?.querySelector('.project-filter');
      const select = box?.querySelector('[role="combobox"]');
      const control = select ?? box?.querySelector(':scope > div > div')?.lastElementChild;
      const label = select?.querySelector('span.truncate');
      const next = bar?.querySelector('.limits');
      if (!box || !control || !next || (select && !label)) throw new Error('Missing bottom bar parts');
      return {
        past: control.getBoundingClientRect().right - box.getBoundingClientRect().right,
        overlap: control.getBoundingClientRect().right - next.getBoundingClientRect().left,
        hidden: label ? label.scrollWidth - label.clientWidth : 0,
      };
    });
    expect(fit.past, `${String(width)}px past its box`).toBeLessThanOrEqual(0.5);
    expect(fit.overlap, `${String(width)}px over the limits`).toBeLessThanOrEqual(0);
    expect(fit.hidden, `${String(width)}px label`).toBeLessThanOrEqual(0);
  }
});

test('the project chips are only shown when all of them fit', async ({ page }) => {
  await open(page, 'sessions/active', tabletLandscape);
  const filter = page.getByRole('group', { name: 'Project filter' });
  for (const screen of [tabletLandscape, laptop, monitor]) {
    await resize(page, screen);
    const past = await filter.evaluate((box) => {
      const edge = box.getBoundingClientRect().right;
      const shown = [...box.querySelectorAll('button')].filter((button) => button.checkVisibility({ visibilityProperty: true }));
      return Math.max(...shown.map((button) => button.getBoundingClientRect().right - edge));
    });
    expect(past, `${String(screen.width)}px`).toBeLessThanOrEqual(0.5);
  }
  await resize(page, laptop);
  await expect(filter.getByRole('button', { name: 'OrbitAudio' })).toBeVisible();
  await expect(filter.getByRole('combobox')).toHaveCount(0);
});

for (const reading of [false, true]) {
  test(`the open note stays on screen when the page narrows${reading ? ' in reading mode' : ''}`, async ({ page }) => {
    await open(page, 'knowledge', tabletPortrait);
    if (reading) await page.getByRole('button', { name: 'Expand' }).first().click();
    const note = page.getByRole('region', { name: 'Note page' }).getByRole('article');
    await expect(note).toBeVisible();
    await resize(page, phone);
    await expect(note).toBeVisible();
    await expect(page.getByRole('region', { name: 'Contents' })).toBeHidden();
    await resize(page, tabletPortrait);
    await expect(note).toBeVisible();
  });
}

test('a phone still starts with the contents list', async ({ page }) => {
  await open(page, 'knowledge', phone);
  await expect(page.getByRole('region', { name: 'Contents' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Note page' })).toBeHidden();
});

for (const screen of [laptop, tabletPortrait, phone]) {
  test(`the improvement strip does not move between Issues and Prevention at ${String(screen.width)}px`, async ({ page }) => {
    await open(page, 'issues', screen);
    const strip = page.getByRole('list', { name: 'Improvement loop' });
    const before = await strip.boundingBox();
    await page.evaluate(() => {
      window.location.hash = '#/issues/tags';
    });
    await expect(page.getByRole('heading', { name: 'Prevention', level: 1 })).toBeVisible();
    await painted(page);
    expect((await strip.boundingBox())?.y).toBe(before?.y);
  });
}

test('chart values do not run into each other on a phone', async ({ page }) => {
  await open(page, 'statistics/overview', phone);
  const chart = page.getByRole('region', { name: 'Median time to merge' });
  for (const period of ['Day', 'Week', 'Month']) {
    await page.getByRole('group', { name: 'Period of all blocks' }).getByRole('button', { name: period, exact: true }).click();
    await painted(page);
    const result = await chart.evaluate((section) => {
      const boxes = [...section.querySelectorAll('li span')]
        .filter((label) => label.checkVisibility({ visibilityProperty: true }))
        .map((label) => label.getBoundingClientRect());
      const hits = boxes.flatMap((a, index) =>
        boxes.slice(index + 1).filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom),
      );
      return { shown: boxes.length, hits: hits.length };
    });
    expect(result.shown, period).toBeGreaterThan(0);
    expect(result.hits, period).toBe(0);
  }
});

test('every blind test round tab can be reached on a phone', async ({ page }) => {
  await open(page, 'blind-tests/bt-1', phone);
  const strip = page.getByRole('tablist', { name: 'Blind test rounds' });
  expect(await strip.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  for (const tab of await strip.getByRole('tab').all()) {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(tab).toBeInViewport({ ratio: 1 });
  }
});

test('the agents filter shows every option without its own scroller', async ({ page }) => {
  await open(page, 'statistics/definitions', tabletPortrait);
  const last = page.getByRole('checkbox', { name: 'verifier' });
  await expect(last).toBeVisible();
  const hidden = await last.evaluate((box) => {
    const list = box.closest('label')?.parentElement;
    if (!list) throw new Error('Missing option list');
    return list.scrollHeight - list.clientHeight;
  });
  expect(hidden).toBeLessThanOrEqual(0);
});

for (const design of designs) {
  test(`the start of a measure is marked at full height on a day with no issues in ${design}`, async ({ page }) => {
    await open(page, 'issues/tags', laptop);
    await showDesign(page, design);
    const bar = page.locator('.spark > [data-applied][data-empty]').first();
    await expect(bar).toBeAttached();
    const mark = await bar.evaluate((day) => {
      const drawn = getComputedStyle(day, '::before');
      return {
        height: Number.parseFloat(drawn.height),
        width: Number.parseFloat(drawn.width),
        chart: day.parentElement?.getBoundingClientRect().height ?? 0,
      };
    });
    expect(mark.width).toBeGreaterThanOrEqual(2);
    expect(mark.chart).toBeGreaterThan(0);
    expect(mark.height).toBeGreaterThanOrEqual(mark.chart);
  });
}

for (const width of [320, 360, 412]) {
  test(`the actions of Agents fit beside the edges at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/prototype.html#/agents/orchestrators');
    await expect(page.getByRole('button', { name: 'Setup', exact: true })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('searchbox').first()).toBeInViewport({ ratio: 1 });
    expect(await page.locator('.page-head-slot:visible').evaluate((head) => head.scrollWidth - head.clientWidth)).toBeLessThanOrEqual(0);
  });
}
