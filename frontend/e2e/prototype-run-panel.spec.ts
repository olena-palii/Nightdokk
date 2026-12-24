import { expect, test, type Page } from '@playwright/test';

const RUNS = ['run-103', 'run-104', 'run-105', 'run-110', 'run-111', 'run-115', 'run-117', 'run-118', 'desk-7f3a'] as const;
const SIZES = [
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 1280, height: 720 },
  { width: 1024, height: 640 },
  { width: 900, height: 700 },
  { width: 768, height: 600 },
  { width: 390, height: 844 },
  { width: 360, height: 640 },
] as const;
const DECISION = /^(Approve|Request changes|Allow|Deny|Continue|Raise|Stop the run|Ask agent|Answer in chat)/;

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const images = [...document.images].filter((image) => image.loading !== 'lazy' && image.checkVisibility());
    await Promise.all(images.map((image) => image.decode()));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
}

async function audit(page: Page, chat: boolean) {
  return page.evaluate(
    ({ decision, chat: onChat }) => {
      const out: string[] = [];
      const card = document.querySelector<HTMLElement>('.run-panel');
      if (!card) return ['no run panel'];
      const c = card.getBoundingClientRect();
      const inside = (r: DOMRect) => r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1;
      const inViewport = (r: DOMRect) =>
        r.top >= -1 && r.bottom <= window.innerHeight + 1 && r.left >= -1 && r.right <= window.innerWidth + 1;
      const status = card.querySelector<HTMLElement>('[aria-label="Run status"]');
      if (!status) out.push('no status group');
      else {
        const r = status.getBoundingClientRect();
        if (r.left < c.left - 1 || r.right > c.right + 1) out.push('status group leaves the card');
        for (const part of status.children) {
          const p = part.getBoundingClientRect();
          if (p.right > c.right + 1 || part.scrollWidth > part.clientWidth + 1)
            out.push(`status part clipped: ${part.textContent.slice(0, 30)}`);
        }
      }
      if (onChat) {
        const footer = card.querySelector<HTMLElement>('[data-chat-footer]');
        if (!footer) out.push('no chat footer');
        else {
          const fallback = card.scrollHeight > card.clientHeight + 1;
          if (fallback) footer.scrollIntoView({ block: 'nearest' });
          const r = footer.getBoundingClientRect();
          if (!inside(r) || !inViewport(r))
            out.push(fallback ? 'chat footer not reachable in the scrolling panel' : 'chat footer not fully in view');
        }
        const log = card.querySelector<HTMLElement>('[role="log"]');
        if (log && log.scrollHeight - log.clientHeight - log.scrollTop > 1)
          out.push(`chat ${String(Math.round(log.scrollHeight - log.clientHeight - log.scrollTop))}px short of its end`);
      }
      const flows = getComputedStyle(card.querySelector('.run-panel-body') ?? card).overflowY === 'visible';
      for (const button of card.querySelectorAll<HTMLElement>('button')) {
        if (!decision.test(button.textContent.trim()) || !button.checkVisibility()) continue;
        if (flows) button.scrollIntoView({ block: 'nearest' });
        const r = button.getBoundingClientRect();
        if (!inside(r) || !inViewport(r)) out.push(`decision not in view: ${button.textContent.trim()}`);
      }
      return out;
    },
    { decision: DECISION, chat },
  );
}

const expander = (page: Page) => page.getByRole('button', { name: 'Request changes', expanded: false });

async function auditCollapsedDecision(page: Page): Promise<string[]> {
  const show = expander(page);
  const hidden = await page.evaluate(
    (decision) =>
      [...document.querySelectorAll<HTMLElement>('.run-panel button')].some(
        (button) => decision.test(button.textContent.trim()) && !button.checkVisibility(),
      ),
    DECISION,
  );
  if (!(await show.isVisible())) return hidden ? ['the decision is hidden and nothing shows it'] : [];
  await show.click();
  await settle(page);
  const findings = await audit(page, false);
  await page.getByRole('button', { name: 'Hide', exact: true }).click();
  await settle(page);
  return findings;
}

for (const { width, height } of SIZES) {
  test(`the run panel keeps head, tabs, content, composer and decision reachable at ${String(width)}x${String(height)}`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height });
    const findings: string[] = [];
    for (const id of RUNS) {
      for (const tab of ['chat', 'overview', 'changes']) {
        await page.goto(`/prototype.html#/agents/orchestrators/${id}/${tab}`);
        await expect(page.locator('.run-panel')).toBeVisible();
        if (tab === 'chat') {
          await page.reload();
          await expect(page.locator('.run-panel')).toBeVisible();
        }
        await settle(page);
        findings.push(...(await audit(page, tab === 'chat')).map((line) => `${id}/${tab}: ${line}`));
        findings.push(...(await auditCollapsedDecision(page)).map((line) => `${id}/${tab}, decision shown: ${line}`));
      }
    }
    expect(findings).toEqual([]);
  });
}

for (const { width, height } of [
  { width: 1280, height: 720 },
  { width: 1024, height: 640 },
  { width: 360, height: 640 },
] as const) {
  test(`Full view uses the same run panel at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const findings: string[] = [];
    for (const id of ['run-115', 'run-117', 'run-110']) {
      for (const tab of ['chat', 'overview']) {
        await page.goto(`/prototype.html#/run/${id}/${tab}`);
        await expect(page.locator('.run-panel')).toBeVisible();
        await settle(page);
        findings.push(...(await audit(page, tab === 'chat')).map((line) => `full ${id}/${tab}: ${line}`));
        findings.push(...(await auditCollapsedDecision(page)).map((line) => `full ${id}/${tab}, decision shown: ${line}`));
      }
    }
    expect(findings).toEqual([]);
  });
}

for (const { width, height } of [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
] as const) {
  test(`Full view fills the page and leaves the chat log readable at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const id of ['run-110', 'run-105', 'run-115']) {
      await page.goto(`/prototype.html#/run/${id}/chat`);
      await expect(page.locator('.run-panel')).toBeVisible();
      await settle(page);
      const sizes = await page.evaluate(() => {
        const card = document.querySelector<HTMLElement>('.run-panel');
        const log = card?.querySelector<HTMLElement>('[role="log"]');
        return { gap: window.innerHeight - (card?.getBoundingClientRect().bottom ?? 0), log: log?.clientHeight ?? 0 };
      });
      expect(sizes.gap, `${id}: empty space under the run panel`).toBeLessThan(160);
      expect(sizes.log, `${id}: chat log height`).toBeGreaterThanOrEqual(160);
    }
  });
}

const SHORT_VIEWPORT = 640;
const READABLE_LOG = 160;
const READABLE_LOG_IN_FLOW = 100;

async function geometry(page: Page) {
  return page.evaluate(
    ({ shortViewport, readableLog, readableLogInFlow }) => {
      const out: string[] = [];
      const find = (selector: string) => document.querySelector<HTMLElement>(selector);
      const area = find('.workspace-scroll');
      const card = find('.run-panel');
      const body = card?.querySelector<HTMLElement>('.run-panel-body');
      const strip = card?.querySelector<HTMLElement>('[role="tablist"]');
      const title = card?.querySelector<HTMLElement>('.run-head-bar :is(h1, h2)');
      if (!area || !card || !body || !strip || !title) return ['the run panel is not complete'];
      const view = area.getBoundingClientRect();
      const box = (element: HTMLElement) => {
        const r = element.getBoundingClientRect();
        return { top: Math.max(r.top, view.top), bottom: Math.min(r.bottom, view.bottom) };
      };
      const scrolls = (element: HTMLElement) =>
        ['auto', 'scroll'].includes(getComputedStyle(element).overflowY) && element.scrollHeight > element.clientHeight + 1;
      const scrollers = [area, card, ...card.querySelectorAll<HTMLElement>('*')].filter(scrolls);
      if (scrollers.length > 1)
        out.push(
          `${String(scrollers.length)} vertical scrollers: ${scrollers.map((s) => s.getAttribute('role') ?? s.className).join(' | ')}`,
        );

      const overlap = (nameA: string, a: HTMLElement | null, nameB: string, b: HTMLElement | null) => {
        if (!a?.checkVisibility() || !b?.checkVisibility()) return;
        const [first, second] = [box(a), box(b)];
        const covered = Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top);
        if (covered > 1) out.push(`${nameA} covers ${String(Math.round(covered))}px of ${nameB}`);
      };
      const decision = card.querySelector<HTMLElement>('.run-panel-decision');
      const footer = card.querySelector<HTMLElement>('[data-chat-footer]');
      const log = card.querySelector<HTMLElement>('[role="log"]');
      overlap('the decision', decision, 'the tab body', body);
      overlap('the decision', decision, 'the composer', footer);
      overlap('the decision', decision, 'the tab strip', strip);
      overlap('the composer', footer, 'the chat log', log);

      if (log?.checkVisibility() && footer) {
        const last = [...log.children].at(-1)?.getBoundingClientRect();
        const floor = Math.min(footer.getBoundingClientRect().top, view.bottom);
        const ceiling = Math.max(strip.getBoundingClientRect().bottom, view.top);
        const logBox = log.getBoundingClientRect();
        const visible = Math.round(Math.min(logBox.bottom, floor) - Math.max(logBox.top, ceiling));
        const flow = getComputedStyle(log).overflowY === 'visible';
        if (visible < (flow ? readableLogInFlow : readableLog)) out.push(`${String(visible)}px of the chat log is visible`);
        if (!last || last.bottom > floor + 1 || last.bottom < strip.getBoundingClientRect().bottom + 16)
          out.push('the last message is not in view');
        if (footer.getBoundingClientRect().bottom > view.bottom + 1) out.push('the composer is not in view');
      }

      if (decision?.hasAttribute('data-open') && !decision.querySelector('.run-panel-decision-content button'))
        out.push('the shown decision has nothing to decide');

      for (const scroller of scrollers) scroller.scrollTop = scroller.scrollHeight;
      const pinned = window.innerHeight < shortViewport ? [strip] : [title, strip];
      if (window.innerHeight >= shortViewport)
        pinned.push(...card.querySelectorAll<HTMLElement>('.run-head-bar button[aria-label="Close run details"]'));
      for (const element of pinned) {
        const r = element.getBoundingClientRect();
        if (r.top < view.top - 1 || r.bottom > view.bottom + 1) out.push(`${element.textContent.slice(0, 20)} scrolled out of view`);
      }
      return out;
    },
    { shortViewport: SHORT_VIEWPORT, readableLog: READABLE_LOG, readableLogInFlow: READABLE_LOG_IN_FLOW },
  );
}

for (const { width, height } of [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 360, height: 640 },
  { width: 844, height: 390 },
] as const) {
  for (const [view, path] of [
    ['side panel', 'agents/orchestrators'],
    ['Full view', 'run'],
  ] as const) {
    test(`the ${view} has one scroller, a pinned head and nothing covered at ${String(width)}x${String(height)}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height });
      const findings: string[] = [];
      for (const target of [
        'run-104/chat',
        'run-110/chat',
        'run-115/chat',
        'run-117/chat',
        'run-111/chat',
        'run-108/chat',
        'run-104/overview',
        'run-117/overview',
        'run-111/overview',
        'run-108/overview',
        'run-115/report',
        'run-111/report',
        'run-110/stream',
        'run-110/changes',
        'run-110/effort',
        'run-110/issues',
      ]) {
        await page.goto(`/prototype.html#/${path}/${target}`);
        await page.reload();
        await expect(page.locator('.run-panel')).toBeVisible();
        await settle(page);
        findings.push(...(await geometry(page)).map((line) => `${target}: ${line}`));
        const show = expander(page);
        if (!(await show.isVisible())) continue;
        await show.click();
        await settle(page);
        findings.push(...(await geometry(page)).map((line) => `${target}, decision shown: ${line}`));
        await page.getByRole('button', { name: 'Hide', exact: true }).click();
        await settle(page);
        findings.push(...(await geometry(page)).map((line) => `${target}, decision hidden again: ${line}`));
      }
      expect(findings).toEqual([]);
    });
  }
}

for (const { width, height } of [
  { width: 1280, height: 720 },
  { width: 360, height: 640 },
] as const) {
  test(`scrolling up in the chat offers a way back to the latest message at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/prototype.html#/agents/orchestrators/run-104/chat');
    const log = page.getByRole('log', { name: 'Conversation' });
    const last = log.getByText('Should the component gallery open at');
    await expect(last).toBeInViewport();
    await settle(page);
    await log.hover();
    await page.mouse.wheel(0, -400);
    const latest = page.getByRole('button', { name: 'Latest' });
    await expect(latest).toBeInViewport({ ratio: 1 });
    await expect(last).not.toBeInViewport();
    await latest.click();
    await expect(last).toBeInViewport();
    await expect(latest).toHaveCount(0);
  });
}

for (const { width, height } of [
  { width: 1280, height: 500 },
  { width: 1440, height: 600 },
  { width: 1024, height: 600 },
] as const) {
  test(`the run list stays whole beside a scrolling run at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/prototype.html#/agents/orchestrators/run-110/chat');
    await expect(page.locator('.run-panel')).toBeVisible();
    await settle(page);
    const clipped = await page.evaluate(() => {
      const area = document.querySelector<HTMLElement>('.workspace-scroll');
      const list = document.querySelector<HTMLElement>('.run-split-list');
      if (!area || !list) throw new Error('Missing run list');
      const view = area.getBoundingClientRect();
      return [area.scrollHeight, 60, 0].map((top) => {
        area.scrollTop = top;
        const box = list.getBoundingClientRect();
        return { top: Math.max(0, Math.round(view.top - box.top)), bottom: Math.max(0, Math.round(box.bottom - view.bottom)) };
      });
    });
    expect(clipped).toEqual(clipped.map(() => ({ top: 0, bottom: 0 })));
  });
}

for (const { width, height } of [
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
  { width: 360, height: 640 },
  { width: 844, height: 390 },
] as const) {
  for (const path of ['agents/orchestrators', 'run'] as const) {
    test(`a decision takes one click in ${path} at ${String(width)}x${String(height)}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      for (const [id, action] of [
        ['run-117', /^(Continue with|Raise)/],
        ['run-118', /^(Continue with|Raise)/],
        ['run-115', /^Ask agent to fix/],
        ['run-103', /^Approve/],
      ] as const) {
        await page.goto(`/prototype.html#/${path}/${id}/chat`);
        await page.reload();
        const button = page.getByRole('button', { name: action });
        await button.scrollIntoViewIfNeeded();
        await expect(button).toBeInViewport({ ratio: 1 });
        await button.click();
        await expect(button).toHaveCount(0);
        await expect(page.getByRole('log', { name: 'Conversation' })).toBeVisible();
      }
    });
  }
}

async function barFindings(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('.run-panel-decision');
    const text = bar?.querySelector<HTMLElement>('p');
    if (!bar || !text) return ['no decision bar'];
    const out: string[] = [];
    if (text.getBoundingClientRect().width < 200) out.push(`the text is ${String(Math.round(text.getBoundingClientRect().width))}px wide`);
    const buttons = [...bar.querySelectorAll<HTMLElement>('.run-panel-decision-row button')];
    if (buttons.length === 0) out.push('no button in the bar');
    for (const button of buttons) {
      const r = button.getBoundingClientRect();
      const name = button.textContent.trim();
      if (r.left < 0 || r.right > window.innerWidth || r.bottom > window.innerHeight) out.push(`${name} leaves the window`);
      for (const [x, y] of [
        [r.left + 3, r.top + r.height / 2],
        [r.right - 3, r.top + r.height / 2],
      ] as const)
        if (!button.contains(document.elementFromPoint(x, y))) out.push(`${name} is covered`);
    }
    return out;
  });
}

for (const { width, height } of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
  { width: 1440, height: 1200 },
] as const) {
  for (const path of ['agents/orchestrators', 'run'] as const) {
    test(`the decision bar in ${path} stays readable and uncovered at ${String(width)}x${String(height)}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const findings: string[] = [];
      for (const id of ['run-103', 'run-104', 'run-115', 'run-117', 'run-118']) {
        await page.goto(`/prototype.html#/${path}/${id}/overview`);
        await page.reload();
        await expect(page.locator('.run-panel-decision-row')).toBeVisible();
        await expect(page.getByRole('textbox', { name: 'Review comment' })).toBeHidden();
        await settle(page);
        findings.push(...(await barFindings(page)).map((line) => `${id}: ${line}`));
      }
      expect(findings).toEqual([]);
    });
  }
}

test('an opened decision closes when another run is opened', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/prototype.html#/agents/orchestrators/run-115/overview');
  await expander(page).click();
  await expect(page.getByRole('button', { name: 'Hide', exact: true })).toBeVisible();
  await page.goto('/prototype.html#/agents/orchestrators/run-110/overview');
  await expect(page.locator('.run-panel').getByText('run-110', { exact: true })).toBeVisible();
  await page.goto('/prototype.html#/agents/orchestrators/run-115/overview');
  await expect(expander(page)).toBeVisible();
  await expect(page.getByRole('tabpanel', { name: 'Run details' })).toBeVisible();
});

test('a paused run shows a note and no decision to open', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/prototype.html#/agents/orchestrators');
  for (const path of ['agents/orchestrators', 'run']) {
    await page.goto(`/prototype.html#/${path}/run-102/overview`);
    const pause = page.getByRole('button', { name: 'Pause', exact: true });
    if (await pause.isVisible()) await pause.click();
    await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Run note' })).toContainText('Paused by you');
    await expect(expander(page)).toHaveCount(0);
  }
});
