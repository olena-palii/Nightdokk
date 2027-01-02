import { expect, test, type Page } from '@playwright/test';
import { laptop, phone, tabletLandscape, tabletPortrait } from './screens';

const DETAILS = [
  '#/runs/orchestrators/run-104/chat',
  '#/runs/orchestrators/run-110/overview',
  '#/run/run-104/effort',
  '#/stages/review',
  '#/stages/rev-diff',
  '#/library/design-review',
  '#/blind-tests/new',
  '#/blind-tests/bt-1',
] as const;

const AT_LEAST: Record<string, number> = {
  '#/stages/review': 5,
  '#/projects': 5,
  '#/blind-tests/new': 6,
  '#/library/design-review': 2,
  '#/boards': 3,
};

async function mapPages(page: Page): Promise<string[]> {
  await page.goto('/prototype.html#/projects');
  await page.getByRole('button', { name: 'Workspace map' }).click();
  const labels = await page.getByRole('navigation', { name: 'Main' }).locator('section button').allTextContents();
  await page.keyboard.press('Escape');
  const hashes: string[] = [];
  for (const label of labels) {
    await page.getByRole('button', { name: 'Workspace map' }).click();
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('button', { name: label.replace(/\d+$/, '').trim(), exact: true })
      .click();
    hashes.push(await page.evaluate(() => window.location.hash));
  }
  return [...new Set(hashes)];
}

const OPENER = '[aria-haspopup]:not([aria-haspopup="false"])';
const POPUP = '[data-popover], [role="dialog"], .port-map';

async function openersOf(page: Page): Promise<string[]> {
  return page.evaluate(
    (selector) =>
      [...document.querySelectorAll<HTMLElement>(selector)]
        .filter((el) => el.getClientRects().length > 0 && !el.hasAttribute('disabled'))
        .map((el, index) => {
          el.setAttribute('data-opener', String(index));
          return el.getAttribute('aria-label') ?? el.getAttribute('title') ?? el.textContent.trim().slice(0, 40);
        }),
    OPENER,
  );
}

async function coveredPoints(page: Page): Promise<string[]> {
  return page.evaluate((selector) => {
    const popups = [...document.querySelectorAll<HTMLElement>(selector)].filter((element) => element.checkVisibility());
    const popup = popups.at(-1);
    if (!popup) return ['no popup opened'];
    const box = popup.getBoundingClientRect();
    const out: string[] = [];
    if (box.left < -1 || box.top < -1 || box.right > window.innerWidth + 1 || box.bottom > window.innerHeight + 1) {
      out.push(`outside the viewport: ${[box.left, box.top, box.right, box.bottom].map(Math.round).join(',')}`);
    }
    const inset = Math.min(18, box.width / 4, box.height / 4);
    for (let row = 0; row <= 6; row += 1) {
      for (let column = 0; column <= 6; column += 1) {
        const x = Math.min(window.innerWidth - 1, Math.max(0, box.left + inset + ((box.width - 2 * inset) * column) / 6));
        const y = Math.min(window.innerHeight - 1, Math.max(0, box.top + inset + ((box.height - 2 * inset) * row) / 6));
        const top = document.elementFromPoint(x, y);
        if (!top || !popup.contains(top))
          out.push(
            `${String(Math.round(x))},${String(Math.round(y))} covered by ${top?.tagName ?? 'nothing'}.${String(top?.className).slice(0, 40)}`,
          );
      }
    }
    return out;
  }, POPUP);
}

const visiblePopups = (page: Page) => page.locator(POPUP).filter({ visible: true });

for (const { width, height } of [laptop, tabletLandscape, tabletPortrait, phone]) {
  test(`every opener on every page opens a popup that is on top and inside the viewport at ${String(width)}px`, async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width, height });
    const found: string[] = [];
    const pages = [...(await mapPages(page)), ...DETAILS];
    expect(pages.length, 'pages reached from the Map').toBeGreaterThan(12);
    for (const hash of pages) {
      await page.goto(`/prototype.html${hash}`);
      await expect(page.locator('main:visible')).toBeVisible();
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      });
      const docked = page.getByRole('button', { name: /^Close .* lead$/ });
      if (await docked.isVisible()) await docked.click();
      const names = await openersOf(page);
      found.push(`${hash}: ${names.join(' | ')}`);
      expect(names.length, `${hash} openers`).toBeGreaterThanOrEqual(AT_LEAST[hash] ?? 1);
      for (const [index, name] of names.entries()) {
        const opener = page.locator(`[data-opener="${String(index)}"]:visible`);
        await opener.scrollIntoViewIfNeeded();
        await opener.click();
        await expect(visiblePopups(page).last()).toBeVisible();
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        expect(await coveredPoints(page), `${hash} · ${name}`).toEqual([]);
        const inner = page.locator('[role="dialog"] [aria-haspopup]:not([aria-haspopup="false"]):not([aria-haspopup="dialog"]):visible');
        for (let item = 0; item < (await inner.count()); item += 1) {
          await inner.nth(item).click();
          await expect(page.locator('[data-popover]').last()).toBeVisible();
          expect(await coveredPoints(page), `${hash} · ${name} · inner ${String(item)}`).toEqual([]);
          await page.keyboard.press('Escape');
          await expect(page.locator('[data-popover]')).toHaveCount(0);
        }
        await page.keyboard.press('Escape');
        await expect(visiblePopups(page), `${hash} · ${name} closes`).toHaveCount(0);
      }
    }
    console.log(`openers at ${String(width)}px\n${found.join('\n')}`);
  });
}

const MODEL = 'Run agent model';

for (const { hash, name } of [
  { hash: '#/stages/work', name: MODEL },
  { hash: '#/blind-tests/new', name: 'Add version' },
]) {
  test(`the keyboard opens, enters and leaves the ${name} popup on ${hash}`, async ({ page }) => {
    await page.setViewportSize(laptop);
    await page.goto(`/prototype.html${hash}`);
    const opener = page.getByRole(name === MODEL ? 'combobox' : 'button', { name }).first();
    await opener.focus();
    await page.keyboard.press('Enter');
    const popup = page.locator('[data-popover]').last();
    await expect(popup).toBeVisible();
    if (name === MODEL) await expect(opener).toHaveAttribute('aria-activedescendant', /.+/);
    else await expect(popup.locator(':focus')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-popover]')).toHaveCount(0);
    await expect(opener).toBeFocused();
  });
}

test('Tab past the last control closes a popup and gives focus back to its opener', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/blind-tests/new');
  const opener = page.getByRole('button', { name: 'Add version' }).first();
  await opener.focus();
  await page.keyboard.press('Enter');
  const popup = page.locator('[data-popover]');
  await expect(popup.locator(':focus')).toHaveCount(1);
  await popup.locator('button:not([disabled]), input:not([disabled])').last().focus();
  await page.keyboard.press('Tab');
  await expect(popup).toHaveCount(0);
  await expect(opener).toBeFocused();
});
