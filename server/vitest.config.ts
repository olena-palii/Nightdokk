import { env } from 'node:process';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', '*.test.js'],
    environment: 'node',
    maxWorkers: env.CI === undefined ? 2 : '100%',
    setupFiles: './src/test/properties.ts',
  },
});
