import { expect, test, type Page } from '@playwright/test';

const journal = (page: Page) => page.getByRole('list', { name: 'Coordinator journal' });

async function open(page: Page, runId: string) {
  await page.goto(`/prototype.html#/agents/orchestrators/${runId}/decisions`);
  await expect(journal(page)).toBeVisible();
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

test('a decision is yellow, a blocker red and an action plain', async ({ page }) => {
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

test('an entry opens the tab it concerns, in the same run', async ({ page }) => {
  await open(page, 'run-104');
  await expect(journal(page).getByRole('listitem')).toHaveCount(6);
  await page.getByRole('button', { name: 'Issue ND-36' }).click();
  await expect(page).toHaveURL(/run-104\/issues$/);
  await page.goBack();
  await journal(page).getByRole('listitem').filter({ hasText: 'Route: skipped Reproduce' }).getByRole('button', { name: 'Plan' }).click();
  await expect(page).toHaveURL(/run-104\/plan$/);
});
