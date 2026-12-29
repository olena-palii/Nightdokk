import { expect, test, type Page } from '@playwright/test';
import { laptop, phone } from './screens';

const OPEN = { name: 'Open Statement import · Manager' };

async function pageBox(page: Page) {
  return page.locator('.workspace-scroll:visible').boundingBox();
}

for (const { width, height } of [laptop, phone]) {
  test(`the manager is a floating window that leaves the page alone at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/prototype.html#/knowledge');
    const before = await pageBox(page);
    await page.getByRole('button', OPEN).click();
    const win = page.getByRole('dialog', { name: 'Statement import · Manager' });
    await expect(win).toBeVisible();
    expect(await pageBox(page), 'the page keeps its width and height').toEqual(before);
    const head = await page.locator('.page-head-slot:visible').boundingBox();
    if (!head) throw new Error('Missing page head');
    const covered = await win.evaluate((el, headBottom) => {
      const box = el.getBoundingClientRect();
      const out: string[] = [];
      if (box.left < -1 || box.top < -1 || box.right > window.innerWidth + 1 || box.bottom > window.innerHeight + 1)
        out.push('outside the viewport');
      if (box.top < headBottom - 1) out.push('covers the page head');
      for (let row = 0; row <= 6; row += 1) {
        for (let column = 0; column <= 6; column += 1) {
          const x = box.left + 18 + ((box.width - 36) * column) / 6;
          const y = box.top + 18 + ((box.height - 36) * row) / 6;
          const top = document.elementFromPoint(x, y);
          if (!top || !el.contains(top)) out.push(`${String(Math.round(x))},${String(Math.round(y))} covered`);
        }
      }
      return out;
    }, head.y + head.height);
    expect(covered).toEqual([]);
    await expect(win.getByRole('button', { name: 'Close Statement import · Manager' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(win).toHaveCount(0);
  });
}

test('the window resizes from its corner and keeps its size when closed and opened again', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/knowledge');
  await page.getByRole('button', OPEN).click();
  const win = page.getByRole('dialog', { name: 'Statement import · Manager' });
  const before = await win.boundingBox();
  const handle = await page.getByRole('button', { name: 'Resize Statement import · Manager' }).boundingBox();
  if (!before || !handle) throw new Error('Missing window');
  await page.mouse.move(handle.x + 8, handle.y + 8);
  await page.mouse.down();
  await page.mouse.move(handle.x - 92, handle.y - 62);
  await page.mouse.up();
  const after = await win.boundingBox();
  expect(after?.width).toBeGreaterThan(before.width + 50);
  expect(after?.height).toBe(before.height + 70);
  await page.getByRole('button', { name: 'Close Statement import · Manager' }).click();
  await page.getByRole('button', OPEN).click();
  expect(await win.boundingBox()).toEqual(after);
});

test('the left grip changes only the width of the window', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/knowledge');
  await page.getByRole('button', OPEN).click();
  const win = page.getByRole('dialog', { name: 'Statement import · Manager' });
  const before = await win.boundingBox();
  const grip = await win.getByRole('button', { name: 'Resize width of Statement import · Manager' }).boundingBox();
  if (!before || !grip) throw new Error('Missing window');
  const [x, y] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 100, y - 60);
  await page.mouse.up();
  expect(await win.boundingBox()).toEqual({ ...before, x: before.x - 100, width: before.width + 100 });
});

test('in reading mode the window opens from the floating launcher', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/knowledge');
  await page.getByRole('button', { name: 'Expand' }).click();
  await expect(page.locator('.shift-mast')).toBeHidden();
  await page.getByRole('button', OPEN).click();
  const win = page.getByRole('dialog', { name: 'Statement import · Manager' });
  const box = await win.boundingBox();
  const launcher = await page.getByRole('button', OPEN).boundingBox();
  expect(box && launcher && box.y + box.height <= launcher.y).toBe(true);
});

test('on a phone the manager expands above the page title and can shrink again', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/prototype.html#/knowledge');
  await page.getByRole('button', OPEN).click();
  const win = page.getByRole('dialog', { name: 'Statement import · Manager' });
  const grip = win.getByRole('button', { name: 'Resize height of Statement import · Manager' });
  const before = await win.boundingBox();
  if (!before) throw new Error('Missing window');
  await grip.click();
  const expanded = await win.boundingBox();
  if (!expanded) throw new Error('Missing expanded window');
  expect(expanded.y).toBeGreaterThanOrEqual(0);
  expect(expanded.y).toBeLessThan(before.y);
  expect(expanded.y + expanded.height).toBe(before.y + before.height);
  await expect(win.getByRole('button', { name: 'Close Statement import · Manager' })).toBeInViewport();
  await grip.click();
  expect(await win.boundingBox()).toEqual(before);
  await grip.press('ArrowDown');
  expect((await win.boundingBox())?.height).toBeLessThan(before.height);
});
