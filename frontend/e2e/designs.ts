import type { Page } from '@playwright/test';
import { DESIGNS } from '../src/features/appearance/design';

export const designs = DESIGNS.map(({ value }) => value);

export async function showDesign(page: Page, design: string) {
  await page.evaluate((name) => {
    document.documentElement.dataset['design'] = name;
  }, design);
}
