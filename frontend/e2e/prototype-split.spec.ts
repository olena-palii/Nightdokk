import { expect, test, type Page } from '@playwright/test';
import { laptop, monitor, phone, tabletLandscape, tabletPortrait } from './screens';
import { showLongSessionList } from './sessions-list';

const details = (page: Page) => page.getByRole('separator', { name: 'Resize run details' });
const contents = (page: Page) => page.getByRole('separator', { name: 'Resize contents' });

async function box(page: Page, selector: string) {
  const found = await page.locator(selector).boundingBox();
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
}

async function drag(page: Page, handle: ReturnType<typeof details>, distance: number) {
  const grip = await handle.boundingBox();
  if (!grip) throw new Error('Missing handle');
  const [x, y] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + distance, y, { steps: 4 });
  await page.mouse.up();
}

for (const { width, height } of [monitor, laptop, tabletLandscape, tabletPortrait]) {
  for (const route of ['agents/orchestrators/run-104/overview', 'sessions/active/desk-7f3a/overview']) {
    test(`dragged details of ${route} cover the list without moving it at ${String(width)}x${String(height)}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto(`/prototype.html#/${route}`);
      await expect(details(page)).toBeVisible();
      const list = await box(page, '.run-split-list');
      const before = await box(page, '.run-panel');
      const grip = await details(page).boundingBox();
      expect(grip?.x).toBeGreaterThanOrEqual(before.x);
      const [uncovered, covered] = await page.evaluate(
        ([edge, y]) => [edge - 2, edge + 2].map((x) => Boolean(document.elementFromPoint(x, y)?.closest('.run-split-list'))),
        [before.x, list.y + 80] as const,
      );
      expect([uncovered, covered]).toEqual([true, false]);

      await drag(page, details(page), -150);
      const wider = await box(page, '.run-panel');
      expect(Math.abs(before.x - wider.x - 150)).toBeLessThanOrEqual(1);
      expect(Math.abs(wider.x + wider.width - before.x - before.width)).toBeLessThanOrEqual(1);
      expect(await box(page, '.run-split-list')).toEqual(list);
      const onTop = await page.evaluate(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('.run-panel')), [
        wider.x + 20,
        wider.y + wider.height / 2,
      ] as const);
      expect(onTop).toBe(true);

      await page.reload();
      await expect(details(page)).toBeVisible();
      expect(Math.abs((await box(page, '.run-panel')).x - wider.x)).toBeLessThanOrEqual(1);

      await drag(page, details(page), -width);
      const widest = await box(page, '.run-panel');
      expect(widest.x).toBeGreaterThan(list.x + 60);
      expect(widest.x).toBeLessThan(list.x + 120);

      await drag(page, details(page), width);
      const narrowest = await box(page, '.run-panel');
      expect(Math.abs(narrowest.width - 360)).toBeLessThanOrEqual(1);
      expect(Math.abs(narrowest.x + narrowest.width - before.x - before.width)).toBeLessThanOrEqual(1);
      expect(await box(page, '.run-split-list')).toEqual(list);

      await details(page).dblclick();
      expect(await box(page, '.run-panel')).toEqual(before);
    });
  }
}

test('the Knowledge contents and the note share the width between two limits', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/knowledge');
  await expect(contents(page)).toBeVisible();
  const book = await box(page, '.book');
  const before = await box(page, '.book-contents');
  const fits = async () => {
    const [tree, note] = [await box(page, '.book-contents'), await box(page, '.book-page')];
    expect(Math.abs(note.x - tree.x - tree.width - 16)).toBeLessThanOrEqual(1);
    expect(Math.abs(note.x + note.width - book.x - book.width)).toBeLessThanOrEqual(1);
    return tree.width;
  };

  await drag(page, contents(page), 100);
  expect(Math.abs((await fits()) - before.width - 100)).toBeLessThanOrEqual(1);
  await drag(page, contents(page), laptop.width);
  expect(Math.abs((await fits()) - book.width / 2)).toBeLessThanOrEqual(1);
  await drag(page, contents(page), -laptop.width);
  expect(Math.abs((await fits()) - 224)).toBeLessThanOrEqual(1);
  await contents(page).press('ArrowRight');
  expect(Math.abs((await fits()) - 256)).toBeLessThanOrEqual(1);
  await contents(page).dblclick();
  expect(await fits()).toBe(before.width);
});

test('a kept width changes nothing where only one side is shown', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('nightdokk:details-width', '0');
    window.localStorage.setItem('nightdokk:knowledge-contents', '0.5');
  });
  for (const { screen, route, card, handle } of [
    { screen: { width: 699, height: 800 }, route: 'agents/orchestrators/run-104/overview', card: '.run-panel', handle: details },
    { screen: { width: 800, height: 530 }, route: 'agents/orchestrators/run-104/overview', card: '.run-panel', handle: details },
    { screen: phone, route: 'knowledge/note-3', card: '.book-page', handle: contents },
  ]) {
    await page.setViewportSize(screen);
    await page.goto(`/prototype.html#/${route}`);
    const shown = await box(page, card);
    const main = await box(page, 'main:visible');
    expect(shown.x).toBeGreaterThanOrEqual(main.x);
    expect(shown.width).toBeGreaterThan(main.width * 0.85);
    await expect(handle(page)).toBeHidden();
  }
});

test('an upright tablet switches between runs while the details stay open', async ({ page }) => {
  await page.setViewportSize(tabletPortrait);
  await page.goto('/prototype.html#/agents/requests');
  const rows = page.getByRole('tabpanel', { name: 'Run list' }).locator('tr[aria-selected]');
  for (const index of [0, 1, 2]) {
    await rows.nth(index).click({ position: { x: 24, y: 15 } });
    await expect(rows.nth(index)).toHaveAttribute('aria-selected', 'true');
    await expect(details(page)).toBeVisible();
  }
});

for (const [list, back] of [
  ['agents/done', 'Back to Agents'],
  ['sessions/active', 'Back to Sessions'],
] as const) {
  test(`a phone opens a run of ${list} in Full view and goes back to the same place in the list`, async ({ page }) => {
    await page.setViewportSize(phone);
    await page.goto(`/prototype.html#/${list}`);
    await showLongSessionList(page, list);
    const panel = page.getByRole('tabpanel', { name: 'Run list' });
    const row = panel.locator('tr[aria-selected]').nth(8);
    await row.scrollIntoViewIfNeeded();
    const scrolled = await panel.evaluate((element) => element.scrollTop);
    expect(scrolled).toBeGreaterThan(0);
    await row.click({ position: { x: 60, y: 15 } });
    await expect(page).toHaveURL(/#\/run\//);
    await page.getByRole('button', { name: back }).click();
    await expect(page).toHaveURL(`/prototype.html#/${list}`);
    expect(await panel.evaluate((element) => element.scrollTop)).toBe(scrolled);
  });
}

test('a window that a keyboard makes too small for both keeps the field in use', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto('/prototype.html#/agents/requests/run-110/chat');
  const reason = page.getByLabel('Reason for denying');
  await reason.fill('Too risky');
  await page.setViewportSize({ width: 800, height: 530 });
  await expect(details(page)).toBeHidden();
  await expect(reason).toBeFocused();
  await expect(reason).toHaveValue('Too risky');
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(details(page)).toBeVisible();
  await expect(reason).toBeFocused();
});

for (const [list, run] of [
  ['sessions/active', 'desk-7f3a/overview'],
  ['agents/done', 'run-111/report'],
] as const) {
  test(`a run of ${list} opened by a link on a phone closes to its own list`, async ({ page }) => {
    await page.setViewportSize(phone);
    await page.goto(`/prototype.html#/${list}/${run}`);
    await expect(page.getByRole('button', { name: 'Full view' })).toBeHidden();
    await page.getByRole('button', { name: 'Close run details' }).click();
    await expect(page).toHaveURL(`/prototype.html#/${list}`);
    await expect(page.getByRole('tabpanel', { name: 'Run list' })).toBeVisible();
  });
}

test('Full view in a window made narrow goes back to the list, not to the details', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/agents/requests/run-110/chat');
  await page.getByRole('button', { name: 'Full view' }).click();
  await page.setViewportSize(phone);
  await page.getByRole('button', { name: 'Back to Agents' }).click();
  await expect(page).toHaveURL('/prototype.html#/agents/requests');
});

test('Full view of a manager in a window made narrow goes back to the list, not to the details', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/managers/statement-import/overview');
  await page.getByRole('button', { name: 'Full view' }).click();
  await page.setViewportSize(phone);
  await page.getByRole('button', { name: '← Back to Managers' }).click();
  await expect(page.getByRole('tabpanel', { name: 'List of managers' })).toBeVisible();
});

test('Full view of a manager opened by a link on a phone goes back to the list', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/prototype.html#/manager/statement-import/plan');
  await page.getByRole('button', { name: '← Back to Managers' }).click();
  await expect(page.getByRole('tabpanel', { name: 'List of managers' })).toBeVisible();
});

test('every tab of the narrowest details fits its width on a monitor', async ({ page }) => {
  await page.setViewportSize(monitor);
  await page.goto('/prototype.html#/agents/orchestrators/run-104/overview');
  await details(page).press('Home');
  const panel = page.locator('.run-panel:visible');
  const tabs = panel.getByRole('tab');
  await expect(tabs.first()).toBeVisible();
  const wide: string[] = [];
  for (const tab of await tabs.all()) {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    const spilled = await panel.evaluate((element) => {
      const edge = element.getBoundingClientRect().right;
      return [...element.querySelectorAll('[role="tabpanel"]')].some(
        (part) => part.getBoundingClientRect().right > edge + 1 || part.scrollWidth > part.clientWidth + 1,
      );
    });
    if (spilled) wide.push((await tab.textContent()) ?? '');
  }
  expect(wide).toEqual([]);
});
