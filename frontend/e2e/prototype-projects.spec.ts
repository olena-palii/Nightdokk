import { expect, test } from '@playwright/test';
import { laptop, monitor, phone, tabletLandscape, tabletPortrait } from './screens';

for (const [screen, beside] of [
  [monitor, true],
  [laptop, true],
  [tabletLandscape, true],
  [tabletPortrait, true],
  [phone, false],
] as const) {
  test(`a project's color and icon are ${beside ? 'beside' : 'under'} its name at ${String(screen.width)}px`, async ({ page }) => {
    await page.setViewportSize(screen);
    await page.goto('/prototype.html#/projects');
    const project = page.getByRole('list', { name: 'Workspace Projects' }).getByRole('listitem').first();
    const facts = await project.getByText(/ runs$/).boundingBox();
    const icon = await project.getByRole('button', { name: 'Nightdokk icon' }).boundingBox();
    if (!facts || !icon) throw new Error('The project is not drawn');
    expect(icon.y < facts.y + facts.height).toBe(beside);
  });
}
