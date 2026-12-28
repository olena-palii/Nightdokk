import { existsSync } from 'node:fs';
import { env } from 'node:process';
import { defineConfig, devices } from '@playwright/test';
import { laptop } from './e2e/screens';

const frontendPort = env.NIGHTDOKK_FRONTEND_PORT ?? '4173';
const frontendUrl = `http://127.0.0.1:${frontendPort}`;

const built = Boolean(env.CI) && existsSync('dist/prototype.html');

export default defineConfig({
  testDir: './e2e',
  forbidOnly: !!env.CI,
  fullyParallel: true,
  workers: env.CI ? '100%' : undefined,
  testMatch: ['prototype-*.spec.ts', 'product-*.spec.ts'],
  outputDir: './node_modules/.cache/playwright',
  use: { ...devices['Desktop Chrome'], viewport: laptop, baseURL: frontendUrl, timezoneId: 'Europe/Prague' },
  webServer: {
    command: `${built ? '' : 'npm run build && '}npm run preview -- --host 127.0.0.1 --port ${frontendPort} --strictPort`,
    url: frontendUrl,
  },
});
