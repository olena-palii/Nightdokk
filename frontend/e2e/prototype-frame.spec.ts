import { expect, test } from '@playwright/test';
import { laptop, monitor, phone, screens, tabletLandscape, tabletPortrait } from './screens';

const PAGES = [
  '#/inbox',
  '#/agents/requests',
  '#/agents/orchestrators',
  '#/sessions/active',
  '#/run/run-104/effort',
  '#/projects',
  '#/stages',
  '#/boards',
  '#/library',
  '#/issues/issues',
  '#/issues/tags',
  '#/statistics/overview',
  '#/statistics/profiles',
  '#/experiments',
  '#/blind-tests',
  '#/knowledge',
  '#/settings',
] as const;

for (const { width, height } of screens) {
  test(`the page head is its own row that nothing scrolls under, with every control inside it, at ${String(width)}px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    for (const hash of PAGES) {
      await page.goto(`/prototype.html${hash}`);
      await expect(page.locator('main:visible')).toBeVisible();
      const headings = page.locator('.page-head-slot:visible').getByRole('heading', { level: 1 });
      await expect(headings, `${hash} head`).toHaveCount(hash === '#/run/run-104/effort' ? 0 : 1);
      const problems = await page.evaluate(() => {
        const out: string[] = [];
        const slot = document.querySelector<HTMLElement>('.workspace-page:last-child .page-head-slot');
        const body = document.querySelector<HTMLElement>('.workspace-page:last-child .workspace-scroll');
        const main = document.querySelector('.workspace-page:last-child main');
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

for (const { width, height } of [tabletLandscape, laptop, monitor]) {
  test(`the Agents head and tab strip keep one box across the Agents tabs at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/prototype.html#/agents/requests');
    const boxes = async () => {
      const head = await page.locator('.page-head-slot:visible').boundingBox();
      const tabs = await page.getByRole('tablist', { name: 'Agents view sections' }).boundingBox();
      const rows = await page.locator('.page-head').evaluate((el) => {
        const boxes = [...el.querySelectorAll('button, input')].map((c) => c.getBoundingClientRect());
        return Math.max(...boxes.map((b) => b.top)) < Math.min(...boxes.map((b) => b.bottom)) ? 1 : 2;
      });
      return { head, tabs, rows };
    };
    const reference = await boxes();
    expect(reference.rows, 'the toolbar is one row').toBe(1);
    for (const name of ['Ready for review', 'Running', 'Done', 'Requests']) {
      await page.getByRole('tab', { name, exact: false }).first().click();
      expect(await boxes(), name).toEqual(reference);
    }
  });
}

for (const { width, height } of screens) {
  test(`the footer is one aligned row without a scrollbar at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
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

for (const { route, opener, title } of [
  { route: 'agents/orchestrators', opener: 'Create new', title: 'Create new' },
  { route: 'experiments', opener: 'Create experiment', title: 'Create Experiment' },
  { route: 'knowledge', opener: 'New note', title: 'New note' },
  { route: 'issues/issues', opener: 'Edit OA-10', title: 'Edit OA-10' },
  { route: 'boards', opener: 'Add Playwright visual smoke test', title: 'Add Playwright visual smoke test' },
]) {
  test(`the ${title} dialog shows its whole title and close button on a phone`, async ({ page }) => {
    await page.setViewportSize(phone);
    await page.goto(`/prototype.html#/${route}`);
    await page.getByRole('button', { name: opener, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: title });
    const heading = dialog.getByRole('heading', { name: title, level: 2 });
    await expect(heading).toBeInViewport({ ratio: 1 });
    const cut = await heading.evaluate(async (element) => {
      await document.fonts.ready;
      return { width: element.scrollWidth - element.clientWidth, height: element.scrollHeight - element.clientHeight };
    });
    expect(cut).toEqual({ width: 0, height: 0 });
    await expect(dialog.getByRole('button', { name: 'Close dialog' })).toBeInViewport({ ratio: 1 });
  });
}

test('a phone page keeps at least 55% of the height for its content', async ({ page }) => {
  await page.setViewportSize(phone);
  for (const hash of ['#/inbox', '#/projects', '#/statistics/overview', '#/agents/orchestrators', '#/boards', '#/settings']) {
    await page.goto(`/prototype.html${hash}`);
    const box = await page.locator('.workspace-scroll:visible').boundingBox();
    expect((box?.height ?? 0) / phone.height, hash).toBeGreaterThanOrEqual(0.55);
  }
});

test('the limits and the node status keep their place from page to page, with or without a manager', async ({ page }) => {
  await page.setViewportSize(laptop);
  const place = async (hash: string) => {
    await page.goto(`/prototype.html${hash}`);
    const footer = page.getByRole('contentinfo');
    const limits = footer.getByRole('group', { name: 'Provider limits' });
    const node = footer.getByText('Online', { exact: true });
    await expect(limits).toBeVisible();
    await expect(node).toBeVisible();
    return { limits: await limits.boundingBox(), node: await node.boundingBox() };
  };
  const withManager = await place('#/issues/issues');
  const without = await place('#/statistics/overview');
  expect(without).toEqual(withManager);
});

test('in reading mode the floating launcher leaves the book frame alone on a laptop', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/knowledge');
  await page.getByRole('button', { name: 'Expand' }).last().click();
  await expect(page.locator('.shift-mast')).toBeHidden();
  const launcher = await page.getByRole('button', { name: 'Open Statement import · Manager' }).boundingBox();
  const book = await page.locator('.book').boundingBox();
  expect(launcher && book && book.y + book.height <= launcher.y).toBe(true);
});

test('Boards All tasks keeps the column headings in view while the page scrolls', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/boards');
  await page.getByRole('button', { name: 'Status', exact: true }).click();
  const heading = page.getByRole('region', { name: 'All tasks Waiting' }).locator('header');
  const scroller = page.locator('.workspace-scroll:visible');
  await scroller.evaluate((el) => el.scrollTo(0, 400));
  const top = await scroller.boundingBox();
  const box = await heading.boundingBox();
  expect(box && top && box.y >= top.y - 1 && box.y <= top.y + 4).toBe(true);
});

const TAGS_SHOWN = [
  {
    hash: '#/issues/issues',
    tags: [
      'agent-loop',
      'audio',
      'ui-tokens',
      'contrast',
      'ui-tokens',
      'contrast',
      'ui-tokens',
      'sqlite-lock',
      'ui-tokens',
      'sqlite-lock',
      'audio',
      'ui-tokens',
      'contrast',
      'ui-tokens',
    ],
  },
  { hash: '#/issues/tags', tags: ['ui-tokens', 'contrast', 'audio', 'sqlite-lock', 'agent-loop'] },
];

test('tags on Issues and Prevention never break inside a word', async ({ page }) => {
  for (const { width, height } of [phone, laptop]) {
    await page.setViewportSize({ width, height });
    for (const { hash, tags } of TAGS_SHOWN) {
      await page.goto(`/prototype.html${hash}`);
      const shown = page
        .getByRole('main')
        .getByRole('table')
        .getByText(/^(agent-loop|audio|ui-tokens|contrast|sqlite-lock)$/);
      await expect(shown).toHaveText(tags);
      const broken = await shown.evaluateAll((items) =>
        items
          .filter((tag) => {
            const range = document.createRange();
            range.selectNodeContents(tag);
            const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
            let clipped = false;
            for (let node: Element | null = tag; node && !node.matches('td'); node = node.parentElement)
              clipped ||= node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 1;
            return lines.size > 1 || clipped;
          })
          .map((tag) => tag.textContent),
      );
      expect(broken, `${hash} at ${String(width)}px`).toEqual([]);
    }
  }
});

for (const { width, height } of [laptop, tabletPortrait]) {
  test(`the run list does not widen past its table at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/prototype.html#/agents/orchestrators');
    const panel = page.getByRole('tabpanel', { name: 'Run list' });
    await expect(panel.getByRole('table')).toBeVisible();
    const widths = await panel.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(widths.scroll - widths.client).toBeLessThanOrEqual(1);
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
