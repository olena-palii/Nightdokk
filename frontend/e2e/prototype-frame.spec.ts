import { expect, test } from '@playwright/test';

const PAGES = [
  '#/inbox',
  '#/agents/requests',
  '#/agents/orchestrators',
  '#/agents/sessions',
  '#/run/run-104/effort',
  '#/projects',
  '#/stages',
  '#/boards',
  '#/library',
  '#/issues/issues',
  '#/issues/tags',
  '#/statistics/efficiency',
  '#/experiments',
  '#/blind-tests',
  '#/knowledge',
  '#/settings',
] as const;

for (const width of [620, 820, 1024, 1440]) {
  test(`the page head is its own row that nothing scrolls under, with every control inside it, at ${String(width)}px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 800 });
    for (const hash of PAGES) {
      await page.goto(`/prototype.html${hash}`);
      await expect(page.locator('main')).toBeVisible();
      const problems = await page.evaluate(() => {
        const out: string[] = [];
        const slot = document.querySelector<HTMLElement>('.page-head-slot');
        const body = document.querySelector<HTMLElement>('.workspace-scroll');
        const main = document.querySelector('main');
        if (!slot || !body || !main) return ['missing the page frame'];
        if (slot.childElementCount === 0) return out;
        const head = slot.getBoundingClientRect();
        const first = [...main.querySelectorAll<HTMLElement>('*')].find((el) => el.getBoundingClientRect().height > 0);
        if (first && first.getBoundingClientRect().top < head.bottom - 0.5) out.push('the first body row starts inside the head');
        if (body.getBoundingClientRect().top < head.bottom - 0.5) out.push('the scrolling body starts inside the head');
        for (const el of [slot, ...slot.querySelectorAll<HTMLElement>('.page-head')]) {
          if (getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)') out.push(`the ${el.className || 'slot'} has a background`);
          const position = getComputedStyle(el).position;
          if (position === 'sticky' || position === 'fixed') out.push(`the ${el.className || 'slot'} is ${position}`);
        }
        for (const control of slot.querySelectorAll<HTMLElement>('button, a, input, [role="tab"]')) {
          const box = control.getBoundingClientRect();
          if (box.width === 0) continue;
          let reachable = false;
          for (let node: HTMLElement | null = control.parentElement; node && node !== slot; node = node.parentElement) {
            const { overflowX } = getComputedStyle(node);
            if ((overflowX === 'auto' || overflowX === 'scroll') && node.scrollWidth > node.clientWidth) reachable = true;
          }
          const inside =
            box.left >= head.left - 1 && box.right <= head.right + 1 && box.top >= head.top - 1 && box.bottom <= head.bottom + 1;
          if (!inside && !reachable) out.push(`a control leaves the head: ${control.textContent.trim().slice(0, 24)}`);
        }
        return out;
      });
      expect(problems, `${hash} at ${String(width)}px`).toEqual([]);
    }
  });
}

for (const width of [1024, 1280, 1440]) {
  test(`the Agents head and tab strip keep one box across the Agents tabs at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/prototype.html#/agents/requests');
    const boxes = async () => {
      const head = await page.locator('.page-head-slot').boundingBox();
      const tabs = await page.getByRole('tablist', { name: 'Agents view sections' }).boundingBox();
      const rows = await page.locator('.page-head').evaluate((el) => {
        const boxes = [...el.querySelectorAll('button, input')].map((c) => c.getBoundingClientRect());
        return Math.max(...boxes.map((b) => b.top)) < Math.min(...boxes.map((b) => b.bottom)) ? 1 : 2;
      });
      return { head, tabs, rows };
    };
    const reference = await boxes();
    expect(reference.rows, 'the toolbar is one row').toBe(1);
    for (const name of ['Ready for review', 'Running', 'Done', 'Sessions', 'Requests']) {
      await page.getByRole('tab', { name, exact: false }).first().click();
      expect(await boxes(), name).toEqual(reference);
    }
  });
}

for (const width of [390, 620, 760, 768, 820, 900, 1024, 1440]) {
  test(`the footer is one aligned row without a scrollbar at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/prototype.html#/issues/issues');
    const result = await page.evaluate(() => {
      const footer = document.querySelector<HTMLElement>('.workspace-tools');
      if (!footer) return null;
      const box = footer.getBoundingClientRect();
      const kids = [...footer.children].filter((el) => el.getBoundingClientRect().width > 0).map((el) => el.getBoundingClientRect());
      return {
        height: Math.round(box.height),
        overflow: footer.scrollWidth - footer.clientWidth,
        centres: new Set(kids.map((k) => Math.round((k.top + k.bottom) / 2 / 2))).size,
        inside: kids.every((k) => k.left >= box.left - 1 && k.right <= box.right + 1),
        overlap: kids.some((k, i) => kids.some((other, j) => i < j && k.left < other.right - 1 && other.left < k.right - 1)),
      };
    });
    expect(result).toEqual({ height: 52, overflow: 0, centres: 1, inside: true, overlap: false });
  });
}

for (const hash of ['#/agents/orchestrators', '#/experiments', '#/knowledge', '#/issues/issues', '#/boards']) {
  test(`every dialog on ${hash} fits a 360x640 phone, with its title, close button and actions in view`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(`/prototype.html${hash}`);
    const openers = await page.locator('main [aria-haspopup="dialog"]').count();
    for (let index = 0; index < openers; index += 1) {
      await page.locator('main [aria-haspopup="dialog"]').nth(index).click();
      const dialog = page.getByRole('dialog').last();
      await expect(dialog).toBeVisible();
      const box = await dialog.boundingBox();
      expect(
        box && box.y >= 0 && box.y + box.height <= 640 && box.x >= 0 && box.x + box.width <= 360,
        `${hash} dialog ${String(index)} box`,
      ).toBe(true);
      const heading = await dialog.getByRole('heading').first().boundingBox();
      expect(heading && heading.y >= 0, 'the title is in view').toBe(true);
      const close = await dialog
        .getByRole('button', { name: /^(Close|Cancel)/ })
        .first()
        .boundingBox();
      expect(close && close.y + close.height <= 640, 'a close control is in view').toBe(true);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  });
}

for (const { width, height, share } of [
  { width: 390, height: 844, share: 0.55 },
  { width: 360, height: 640, share: 0.45 },
]) {
  test(`a phone page keeps at least ${String(share * 100)}% of the height for its content at ${String(width)}x${String(height)}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    for (const hash of ['#/inbox', '#/projects', '#/statistics/efficiency', '#/agents/orchestrators', '#/boards', '#/settings']) {
      await page.goto(`/prototype.html${hash}`);
      const box = await page.locator('.workspace-scroll').boundingBox();
      expect((box?.height ?? 0) / height, hash).toBeGreaterThanOrEqual(share);
    }
  });
}

test('the limits and the node status keep their place from page to page, with or without a manager', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const place = async (hash: string) => {
    await page.goto(`/prototype.html${hash}`);
    return page.locator('.workspace-tools .limits').boundingBox();
  };
  const withManager = await place('#/issues/issues');
  const without = await place('#/statistics/efficiency');
  expect(without).toEqual(withManager);
});

test('in reading mode the floating launcher leaves the book frame alone at 1440x900', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/prototype.html#/knowledge');
  await page.getByRole('button', { name: 'Expand' }).last().click();
  await expect(page.locator('.shift-mast')).toBeHidden();
  const launcher = await page.getByRole('button', { name: 'Open Quill · Knowledge Manager' }).boundingBox();
  const book = await page.locator('.book').boundingBox();
  expect(launcher && book && book.y + book.height <= launcher.y).toBe(true);
});

test('Boards All tasks keeps the column headings in view while the page scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/prototype.html#/boards');
  await page.getByRole('button', { name: 'All tasks' }).click();
  const heading = page.getByRole('region', { name: 'All tasks Backlog' }).locator('header');
  const scroller = page.locator('.workspace-scroll');
  await scroller.evaluate((el) => el.scrollTo(0, 400));
  const top = await scroller.boundingBox();
  const box = await heading.boundingBox();
  expect(box && top && box.y >= top.y - 1 && box.y <= top.y + 4).toBe(true);
});

test('tags on Issues and Prevention never break inside a word', async ({ page }) => {
  for (const width of [620, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const hash of ['#/issues/issues', '#/issues/tags']) {
      await page.goto(`/prototype.html${hash}`);
      const broken = await page.evaluate(
        () =>
          [...document.querySelectorAll<HTMLElement>('main .text-style-code > span.truncate')].filter(
            (tag) => tag.getClientRects().length > 1 || tag.offsetHeight > 24,
          ).length,
      );
      expect(broken, `${hash} at ${String(width)}px`).toBe(0);
    }
  }
});

for (const width of [1440, 768]) {
  test(`the run list does not widen past its table at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/prototype.html#/agents/orchestrators');
    const panel = page.getByRole('tabpanel', { name: 'Run list' });
    const widths = await panel.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(widths.scroll - widths.client).toBeLessThanOrEqual(width >= 1440 ? 1 : 400);
  });
}

test('focus mode keeps the run controls and the selected tab available across reload', async ({ page }) => {
  await page.goto('/prototype.html#/agents/requests');
  await page.getByRole('button', { name: 'Enter focus mode' }).click();
  await expect(page.getByRole('navigation', { name: 'Pages' })).toBeHidden();
  await page.getByRole('tab', { name: /Ready for review/ }).click();
  await expect(page.getByRole('button', { name: 'Create new' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Exit focus mode' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Ready for review/, selected: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('navigation', { name: 'Pages' })).toBeVisible();
});
