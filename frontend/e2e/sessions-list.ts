import type { Page } from '@playwright/test';

export async function showLongSessionList(page: Page, list: string) {
  if (!list.startsWith('sessions/')) return;
  await page.getByRole('group', { name: 'Kind of session' }).getByRole('button', { name: 'Orchestrator' }).click();
}
