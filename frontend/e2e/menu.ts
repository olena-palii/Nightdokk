import type { Page } from '@playwright/test';

export const collapseMenu = (page: Page) => page.addInitScript(() => localStorage.setItem('nightdokk:menu', 'icons'));

export const collapseMenuBehindDialogs = (page: Page) => page.locator('.menu-toggle').evaluate((button: HTMLElement) => button.click());
