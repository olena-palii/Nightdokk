import { expect, test, type Locator, type Page } from '@playwright/test';
import { laptop, phone, tabletLandscape, tabletPortrait } from './screens';

const STORY = 'Modular Feature Architecture';
const TASK = 'Add Playwright visual smoke test';
const LAYOUTS = [
  { button: 'Story', regions: STORY },
  { button: 'Status', regions: 'All tasks' },
] as const;
const HOLD_MS = 600;

type Layout = (typeof LAYOUTS)[number];
interface Point {
  x: number;
  y: number;
}

async function openBoard(page: Page, size: { width: number; height: number }, layout: Layout) {
  await page.setViewportSize(size);
  await page.clock.install({ time: 0 });
  await page.goto('/prototype.html#/boards');
  await page.getByRole('button', { name: layout.button, exact: true }).click();
  await expect(cardIn(page, layout, 'Waiting')).toBeVisible();
  await page.clock.pauseAt(60_000);
}

function column(page: Page, layout: Layout, name: string) {
  return page.getByRole('region', { name: `${layout.regions} ${name}`, exact: true });
}

function cardIn(page: Page, layout: Layout, name: string) {
  return column(page, layout, name).getByRole('group', { name: TASK });
}

async function middle(target: Locator): Promise<Point> {
  const box = await target.boundingBox();
  if (!box) throw new Error('Expected the element to be on the page');
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}

async function finger(page: Page) {
  const session = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: Point[]) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints });
  let at: Point = { x: 0, y: 0 };
  return {
    down: async (point: Point) => {
      at = point;
      await send('touchStart', [point]);
    },
    slide: async (to: Point) => {
      const from = at;
      for (let step = 1; step <= 10; step += 1) {
        at = { x: from.x + ((to.x - from.x) * step) / 10, y: from.y + ((to.y - from.y) * step) / 10 };
        await send('touchMove', [at]);
      }
    },
    up: () => send('touchEnd', []),
  };
}

async function holdUntilInView(page: Page, target: Locator, bottom: number) {
  await page.clock.runFor(200);
  for (let turn = 0; turn < 100 && (await middle(target)).y > bottom; turn += 1) await page.clock.runFor(100);
}

function scrollTop(page: Page) {
  return page.locator('.workspace-scroll:visible').evaluate((scroller) => scroller.scrollTop);
}

test.describe('by touch', () => {
  test.use({ hasTouch: true });

  for (const layout of LAYOUTS) {
    test(`a card moves to a column beside it in ${layout.button}`, async ({ page }) => {
      await openBoard(page, tabletLandscape, layout);
      const title = cardIn(page, layout, 'Waiting').getByRole('button', { name: TASK, exact: true });
      await title.scrollIntoViewIfNeeded();
      const touch = await finger(page);
      await touch.down(await middle(title));
      await page.clock.runFor(HOLD_MS);
      const from = await middle(title);
      const done = await middle(column(page, layout, 'Done'));
      await touch.slide({ x: done.x, y: from.y });
      await touch.up();
      await expect(cardIn(page, layout, 'Done')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Close task details' })).toHaveCount(0);
    });

    for (const size of [tabletPortrait, phone]) {
      test(`a card reaches a stacked column while the page scrolls in ${layout.button} at ${String(size.width)}px`, async ({ page }) => {
        await openBoard(page, size, layout);
        const card = cardIn(page, layout, 'Waiting');
        await card.evaluate((element) => element.scrollIntoView({ block: 'center' }));
        const done = column(page, layout, 'Done');
        const heading = done.getByText('Done', { exact: true }).first();
        const before = await scrollTop(page);
        const touch = await finger(page);
        const start = await middle(card);
        await touch.down(start);
        await page.clock.runFor(HOLD_MS);
        await touch.slide({ x: start.x, y: size.height - 10 });
        await holdUntilInView(page, heading, size.height - 150);
        expect(await scrollTop(page), 'the page scrolled under the held card').toBeGreaterThan(before);
        await touch.slide(await middle(heading));
        await touch.up();
        await expect(cardIn(page, layout, 'Done')).toBeAttached();
      });
    }
  }

  test('a quick swipe over a card scrolls the page and moves nothing', async ({ page }) => {
    const [layout] = LAYOUTS;
    await openBoard(page, tabletPortrait, layout);
    const card = cardIn(page, layout, 'Waiting');
    await card.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    const before = await scrollTop(page);
    const start = await middle(card);
    const touch = await finger(page);
    await touch.down(start);
    await touch.slide({ x: start.x, y: start.y - 300 });
    await touch.up();
    expect(await scrollTop(page)).toBeGreaterThan(before + 100);
    await expect(card).toBeAttached();
  });

  test('taps on a card still press its buttons', async ({ page }) => {
    const [layout] = LAYOUTS;
    await openBoard(page, tabletPortrait, layout);
    const card = cardIn(page, layout, 'Waiting');
    await card.getByRole('button', { name: TASK, exact: true }).tap();
    await page.getByRole('button', { name: 'Close task details' }).tap();
    const ready = page.getByRole('group', { name: 'Audit container mount exclusions' });
    await ready.getByRole('combobox', { name: /^Assignee of / }).tap();
    await page.getByRole('option', { name: 'Agent' }).tap();
    await expect(ready.getByRole('combobox', { name: /^Assignee of / })).toHaveAttribute('data-value', 'agent');
  });
});

for (const layout of LAYOUTS) {
  test(`a mouse moves a card in ${layout.button}`, async ({ page }) => {
    await openBoard(page, laptop, layout);
    const title = cardIn(page, layout, 'Waiting').getByRole('button', { name: TASK, exact: true });
    await title.scrollIntoViewIfNeeded();
    const from = await middle(title);
    const done = await middle(column(page, layout, 'Done'));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(done.x, from.y, { steps: 10 });
    await page.mouse.up();
    await expect(cardIn(page, layout, 'Done')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close task details' })).toHaveCount(0);
  });
}

test('Escape during a drag puts the card back and leaves the manager open', async ({ page }) => {
  const [layout] = LAYOUTS;
  await page.addInitScript(() => window.sessionStorage.setItem('nightdokk:manager-window', '{"width":320,"height":320}'));
  await openBoard(page, laptop, layout);
  await page.getByRole('button', { name: /^Open .* Manager$/ }).click();
  const title = cardIn(page, layout, 'Waiting').getByRole('button', { name: TASK, exact: true });
  await title.scrollIntoViewIfNeeded();
  const from = await middle(title);
  const done = await middle(column(page, layout, 'Done'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(done.x, from.y, { steps: 10 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(cardIn(page, layout, 'Waiting')).toBeVisible();
  await expect(page.getByRole('dialog', { name: / Manager$/ })).toBeVisible();
});
