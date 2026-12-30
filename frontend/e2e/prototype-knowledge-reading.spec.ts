import { expect, test, type Page } from '@playwright/test';
import { laptop, phone, tabletLandscape, tabletPortrait } from './screens';

const OPEN_LONG_NOTE = '/prototype.html#/knowledge';

async function boxes(page: Page) {
  return {
    title: await page.locator('.page-head').boundingBox(),
    book: await page.locator('.book').boundingBox(),
    contents: await page.getByRole('region', { name: 'Contents' }).boundingBox(),
    note: await page.getByRole('region', { name: 'Note page' }).boundingBox(),
  };
}

async function scrollNote(page: Page, top: number) {
  const leaf = page.getByRole('group', { name: 'Note text' });
  await leaf.evaluate((element, y) => {
    element.scrollTop = y;
  }, top);
  return leaf;
}

test.describe('Knowledge book on a landscape tablet', () => {
  test.use({ viewport: tabletLandscape });

  test('keeps the title row and the book still while the note scrolls, with two leaves of one height', async ({ page }) => {
    await page.goto(OPEN_LONG_NOTE);
    await expect(page.getByRole('region', { name: 'Note page' })).toBeVisible();
    const before = await boxes(page);
    expect(before.contents?.height).toBe(before.note?.height);
    expect(before.contents?.y).toBe(before.note?.y);

    const leaf = await scrollNote(page, 140);
    expect(await leaf.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    expect(await boxes(page)).toEqual(before);

    const outer = page.locator('.workspace-scroll:visible');
    expect(await outer.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(tabletLandscape.height);
  });

  test('reading mode hides the mast, crew, title and footer, keeps the manager button, and Collapse restores the boxes', async ({
    page,
  }) => {
    await page.goto(OPEN_LONG_NOTE);
    const before = await boxes(page);
    const leaf = await scrollNote(page, 60);
    const scrolled = await leaf.evaluate((element) => element.scrollTop);
    expect(scrolled).toBeGreaterThan(0);
    const title = await page.getByRole('article').getByRole('heading', { level: 2 }).textContent();

    await page.getByRole('button', { name: 'Expand' }).click();
    await expect(page.getByRole('button', { name: 'Collapse' })).toBeVisible();
    await expect(page.getByRole('banner')).toBeHidden();
    await expect(page.getByRole('navigation', { name: 'Pages' })).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: 'Knowledge' })).toBeHidden();
    await expect(page.getByRole('region', { name: 'Contents' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Provider limits' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'GrandCapital' })).toBeHidden();
    expect(await page.locator('.workspace-body').evaluate((element) => element.getBoundingClientRect().bottom)).toBe(
      tabletLandscape.height,
    );
    const manager = page.getByRole('button', { name: 'Open Statement import · Manager' });
    await expect(manager).toBeVisible();
    await expect(page.getByRole('article').getByRole('heading', { level: 2 })).toHaveText(title ?? '');
    expect(await leaf.evaluate((element) => element.scrollTop)).toBe(scrolled);
    const reading = await boxes(page);
    expect(reading.contents?.height).toBe(reading.note?.height);
    expect(reading.book?.y).toBeLessThan(before.book?.y ?? 0);

    await manager.click();
    const chat = page.getByRole('dialog');
    await expect(chat).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(chat).toBeHidden();
    await expect(page.getByRole('button', { name: 'Collapse' })).toBeVisible();
    await expect(page.getByRole('banner')).toBeHidden();
    await page.getByRole('button', { name: 'Collapse' }).click();
    await expect(page.getByRole('banner')).toBeVisible();
    expect(await boxes(page)).toEqual(before);
    expect(await leaf.evaluate((element) => element.scrollTop)).toBe(scrolled);
  });

  test('keeps reading mode over a reload, leaves it on Escape and when the page is left', async ({ page }) => {
    await page.goto(OPEN_LONG_NOTE);
    await page.getByRole('button', { name: 'Expand' }).click();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Collapse' })).toBeVisible();
    await expect(page.getByRole('banner')).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Expand' })).toBeVisible();
    await expect(page.getByRole('banner')).toBeVisible();

    await page.getByRole('button', { name: 'Expand' }).click();
    await page.evaluate(() => {
      window.location.hash = '#/boards';
    });
    await page.evaluate(() => {
      window.location.hash = '#/knowledge';
    });
    await expect(page.getByRole('button', { name: 'Expand' })).toBeVisible();
    await expect(page.getByRole('banner')).toBeVisible();
  });
});

for (const { width, height } of [laptop, tabletPortrait, phone]) {
  test(`the manager button floats at the bottom right in reading mode at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(OPEN_LONG_NOTE);
    const manager = page.getByRole('button', { name: 'Open Statement import · Manager' });
    const inFooter = await manager.boundingBox();
    await page.getByRole('button', { name: 'Expand' }).last().click();
    await expect(page.getByRole('banner')).toBeHidden();
    await expect(page.getByRole('group', { name: 'Provider limits' })).toBeHidden();
    const floating = await manager.boundingBox();
    if (!inFooter || !floating) throw new Error('Missing manager button');
    expect(floating.width).toBe(inFooter.width);
    expect(floating.height).toBe(inFooter.height);
    expect(floating.x + floating.width).toBe(inFooter.x + inFooter.width);
    expect(height - (floating.y + floating.height)).toBeLessThan(16);
    for (const covered of [page.getByRole('group', { name: 'Note text' }), page.getByRole('navigation', { name: 'Knowledge contents' })]) {
      const box = (await covered.isVisible()) ? await covered.boundingBox() : null;
      if (box) expect(box.y + box.height).toBeLessThanOrEqual(floating.y);
    }
    await manager.click();
    await expect(page.getByRole('dialog', { name: 'Statement import · Manager' })).toBeVisible();
    await page.getByRole('button', { name: 'Close Statement import · Manager' }).click();
    await page.getByRole('button', { name: 'Collapse' }).last().click();
    await expect(page.getByRole('group', { name: 'Provider limits' })).toBeVisible();
    expect(await manager.boundingBox()).toEqual(inFooter);
  });
}

test.describe('Knowledge book on a phone', () => {
  test.use({ viewport: phone });

  for (const reading of [false, true]) {
    test(`shows the contents and the note one at a time${reading ? ' in reading mode' : ''}`, async ({ page }) => {
      await page.goto(OPEN_LONG_NOTE);
      const contents = page.getByRole('region', { name: 'Contents' });
      const note = page.getByRole('region', { name: 'Note page' });
      await expect(contents).toBeVisible();
      await expect(note).toBeHidden();
      if (reading) {
        await page.getByRole('button', { name: 'Expand' }).click();
        await expect(page.getByRole('banner')).toBeHidden();
      }
      await contents.getByRole('button', { name: 'Context engineering for coding agents' }).click();
      await expect(note).toBeVisible();
      await expect(contents).toBeHidden();
      await page.getByRole('button', { name: 'Contents' }).click();
      await expect(contents).toBeVisible();
      await expect(note).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(phone.width);
    });
  }
});
