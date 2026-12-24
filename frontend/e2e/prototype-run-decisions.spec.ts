import { expect, test, type Page } from '@playwright/test';

const RUNS = ['run-104', 'run-108', 'run-103', 'run-118'] as const;
const SIZES = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
] as const;

const journal = (page: Page) => page.getByRole('list', { name: 'Coordinator journal' });

async function open(page: Page, runId: string) {
  await page.goto(`/prototype.html#/agents/orchestrators/${runId}/decisions`);
  await expect(journal(page)).toBeVisible();
}

async function audit(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const body = document.querySelector<HTMLElement>('.run-panel-body');
    const list = document.querySelector<HTMLElement>('ol[aria-label="Coordinator journal"]');
    if (!body || !list) return ['no journal in the run panel'];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push('the page scrolls sideways');
    if (body.scrollWidth > body.clientWidth + 1) out.push('the tab body scrolls sideways');
    const bounds = body.getBoundingClientRect();
    const rows = [...list.querySelectorAll<HTMLElement>(':scope > li')];
    rows.forEach((row, index) => {
      const name = `row ${String(index + 1)}`;
      const box = row.getBoundingClientRect();
      if (box.left < bounds.left - 1 || box.right > bounds.right + 1) out.push(`${name} leaves the tab body`);
      const next = rows[index + 1]?.getBoundingClientRect();
      if (next && next.top < box.bottom - 1) out.push(`${name} overlaps the next row`);
      const parts = [...row.querySelectorAll<HTMLElement>('p, dt, dd, button, [data-tone], [title]')].map((part) =>
        part.getBoundingClientRect(),
      );
      if (parts.some((part) => part.left < box.left - 1 || part.right > box.right + 1 || part.bottom > box.bottom + 1))
        out.push(`${name} has text outside it`);
      const head = [...(row.firstElementChild?.children ?? [])].map((part) => part.getBoundingClientRect());
      const clash = head.some((a, i) =>
        head.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1),
      );
      if (clash) out.push(`${name} has overlapping parts in its first line`);
    });
    return out;
  });
}

async function colors(page: Page, kind: 'decision' | 'blocker' | 'action') {
  return page.evaluate((entryKind) => {
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const row = document.querySelector<HTMLElement>(`ol[aria-label="Coordinator journal"] > li[data-kind="${entryKind}"]`);
    if (!canvas || !row) throw new Error(`No ${entryKind} row to measure`);
    const rgb = (color: string) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      return [...canvas.getImageData(0, 0, 1, 1).data];
    };
    const probe = document.createElement('i');
    document.body.append(probe);
    const token = (name: string) => {
      probe.style.color = `var(${name})`;
      return rgb(getComputedStyle(probe).color).join(',');
    };
    const style = getComputedStyle(row);
    const result = {
      edge: rgb(style.borderTopColor),
      fill: rgb(style.backgroundColor).join(','),
      tokens: {
        attention: token('--color-attention'),
        attentionSoft: token('--color-attention-soft'),
        danger: token('--color-danger'),
        dangerSoft: token('--color-danger-soft'),
      },
    };
    probe.remove();
    return result;
  }, kind);
}

for (const { width, height } of SIZES) {
  test(`the Decisions tab fits the run panel with nothing clipped or overlapping at ${String(width)}x${String(height)}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const findings: string[] = [];
    for (const id of RUNS) {
      await open(page, id);
      findings.push(...(await audit(page)).map((line) => `${id}: ${line}`));
      const actions = page.getByRole('switch', { name: 'Show actions' });
      if (await actions.isDisabled()) continue;
      await actions.click();
      findings.push(...(await audit(page)).map((line) => `${id}, with actions: ${line}`));
    }
    expect(findings).toEqual([]);
  });

  test(`a decision is yellow, a blocker red and an action plain at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, 'run-104');
    await page.getByRole('switch', { name: 'Show actions' }).click();
    const decision = await colors(page, 'decision');
    const blocker = await colors(page, 'blocker');
    const action = await colors(page, 'action');
    const { tokens } = decision;
    expect([decision.edge.join(','), decision.fill]).toEqual([tokens.attention, tokens.attentionSoft]);
    expect([blocker.edge.join(','), blocker.fill]).toEqual([tokens.danger, tokens.dangerSoft]);
    expect([tokens.attentionSoft, tokens.dangerSoft]).not.toContain(action.fill);
    const [yr = 0, yg = 0, yb = 0] = decision.edge;
    const [rr = 0, rg = 0, rb = 0] = blocker.edge;
    expect(Math.min(yr, yg) - yb, 'yellow has far more red and green than blue').toBeGreaterThan(40);
    expect(rr - Math.max(rg, rb), 'red has far more red than green or blue').toBeGreaterThan(40);
    expect(yg - rg, 'the decision is yellower than the blocker').toBeGreaterThan(15);
  });
}

test('an entry opens the tab it concerns, in the same run', async ({ page }) => {
  await open(page, 'run-104');
  await expect(journal(page).getByRole('listitem')).toHaveCount(6);
  await page.getByRole('button', { name: 'Issue ND-36' }).click();
  await expect(page).toHaveURL(/run-104\/issues$/);
  await page.goBack();
  await journal(page).getByRole('listitem').filter({ hasText: 'Route: skipped Reproduce' }).getByRole('button', { name: 'Plan' }).click();
  await expect(page).toHaveURL(/run-104\/plan$/);
});
