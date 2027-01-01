import { expect, test, type Page } from '@playwright/test';
import { laptop, monitor, phone, tabletLandscape, tabletPortrait } from './screens';

const chat = (page: Page) => page.getByRole('dialog', { name: 'Nightdokk lead' });
const lists = (page: Page) => page.getByRole('region', { name: /^Needs you/ });

const painted = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

async function boxes(page: Page) {
  await painted(page);
  const [window, list] = await Promise.all([chat(page).boundingBox(), lists(page).boundingBox()]);
  if (!window || !list) throw new Error('The chat and the lists are shown');
  return { window, list };
}

for (const screen of [monitor, laptop, tabletLandscape]) {
  test(`Home opens the chat on half of the page and the lists beside it at ${String(screen.width)}px`, async ({ page }) => {
    await page.setViewportSize(screen);
    await page.goto('/prototype.html#/home');
    await expect(chat(page)).toBeVisible();
    const room = await page.locator('.workspace-page:visible').boundingBox();
    const opened = await boxes(page);
    expect(opened.window.width).toBeGreaterThan((room?.width ?? 0) * 0.45);
    expect(opened.window.width).toBeLessThan((room?.width ?? 0) * 0.52);
    expect(opened.list.x + opened.list.width).toBeLessThanOrEqual(opened.window.x);
  });
}

test('the lists of Home get narrower as the chat gets wider, and the chat covers them when they have no more room', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/home');
  const grip = page.getByRole('button', { name: 'Resize width of Nightdokk lead' });
  const before = (await boxes(page)).list.width;
  await grip.press('ArrowLeft');
  await grip.press('ArrowLeft');
  const widened = await boxes(page);
  expect(widened.list.width).toBeLessThan(before);
  expect(widened.list.x + widened.list.width).toBeLessThanOrEqual(widened.window.x);
  await page.getByRole('button', { name: 'Full screen for Nightdokk lead' }).click();
  const covered = await boxes(page);
  expect(covered.list.width).toBeLessThan(before);
  expect(covered.window.x).toBeLessThanOrEqual(covered.list.x);
  expect(covered.list.width).toBeGreaterThanOrEqual(300);
});

test('closing the chat gives the lists the whole page, and Home opens it again the next time', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/home');
  const narrow = (await boxes(page)).list.width;
  await page.getByRole('button', { name: 'Close Nightdokk lead' }).click();
  await expect(chat(page)).toHaveCount(0);
  await painted(page);
  expect((await lists(page).boundingBox())?.width).toBeGreaterThan(narrow * 1.5);
  const pages = page.getByRole('navigation', { name: 'Pages' });
  await pages.getByRole('button', { name: 'Notes', exact: true }).click();
  await pages.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(chat(page)).toBeVisible();
});

for (const screen of [tabletPortrait, phone]) {
  test(`Home starts with the chat closed at ${String(screen.width)}px, and the button at the bottom opens it`, async ({ page }) => {
    await page.setViewportSize(screen);
    await page.goto('/prototype.html#/home');
    await expect(lists(page)).toBeVisible();
    await expect(chat(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Open Nightdokk lead' }).click();
    await expect(chat(page)).toBeVisible();
    await page.getByRole('button', { name: 'Close Nightdokk lead' }).click();
    await expect(chat(page)).toHaveCount(0);
  });
}

const report = (page: Page) => page.getByRole('region', { name: 'Move the run filters into one menu' });
const seeResult = (page: Page) => page.getByRole('button', { name: 'See result: Move the run filters into one menu' });

for (const screen of [monitor, laptop, tabletLandscape]) {
  test(`a report opens in place of the chat, beside the lists, at ${String(screen.width)}px`, async ({ page }) => {
    await page.setViewportSize(screen);
    await page.goto('/prototype.html#/home');
    await expect(chat(page)).toBeVisible();
    await seeResult(page).click();
    await expect(chat(page)).toHaveCount(0);
    const [pane, list] = await Promise.all([report(page).boundingBox(), lists(page).boundingBox()]);
    expect(list && pane && list.x + list.width <= pane.x).toBe(true);
    await expect(page.getByRole('button', { name: 'Approve & merge' })).toBeInViewport();

    await page.getByRole('button', { name: 'Open Nightdokk lead' }).click();
    const [window, covered] = await Promise.all([chat(page).boundingBox(), report(page).boundingBox()]);
    expect(window && covered && window.x <= covered.x + 16 && window.y <= covered.y + 16).toBe(true);
    await page.getByRole('button', { name: 'Close Nightdokk lead' }).click();
    await expect(report(page)).toBeVisible();

    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(report(page)).toHaveCount(0);
    await expect(chat(page)).toBeVisible();
    await expect(seeResult(page)).toBeFocused();
  });
}

for (const screen of [tabletPortrait, phone]) {
  test(`a report opens over the page at ${String(screen.width)}px, and Back returns to the same place`, async ({ page }) => {
    await page.setViewportSize({ width: screen.width, height: 520 });
    await page.goto('/prototype.html#/home');
    await page.getByRole('button', { name: 'Run reliability, 12 tasks' }).click();
    const scroll = page.locator('.workspace-scroll:visible');
    const task = page.getByRole('button', { name: 'Let every dialog close with Escape', exact: true });
    await task.scrollIntoViewIfNeeded();
    const before = await scroll.evaluate((element) => element.scrollTop);
    expect(before).toBeGreaterThan(0);
    await task.click();
    const opened = page.getByRole('region', { name: 'Let every dialog close with Escape' });
    const [pane, area] = await Promise.all([opened.boundingBox(), page.locator('.workspace-page:visible').boundingBox()]);
    expect(pane?.width).toBe(area?.width);
    expect(pane?.height).toBe(area?.height);
    await page.goBack();
    await expect(opened).toHaveCount(0);
    expect(await scroll.evaluate((element) => element.scrollTop)).toBe(before);
  });
}
