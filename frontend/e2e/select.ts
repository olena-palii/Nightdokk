import type { Locator } from '@playwright/test';

export async function pick(select: Locator, valueOrLabel: string) {
  await select.click();
  const list = select.page().getByRole('listbox');
  await list.locator(`[data-value="${valueOrLabel}"], [role="option"]:text-is("${valueOrLabel}")`).first().click();
}
