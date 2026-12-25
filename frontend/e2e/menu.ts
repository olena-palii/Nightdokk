import type { Page } from '@playwright/test';

export const collapseMenu = (page: Page) => page.addInitScript(() => localStorage.setItem('nightdokk:menu', 'icons'));
