import { env } from 'node:process';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { configDefaults, defineConfig } from 'vitest/config';
import { productBundleHasNoPrototype } from './vite.productBundle';

function prototypeAtRoot(): Plugin {
  return {
    name: 'prototype-at-root',
    apply: (_, { command, mode }) => command === 'serve' && mode === 'prototype',
    transformIndexHtml: { order: 'pre', handler: (html) => html.replace('/src/main.tsx', '/src/prototype/main.tsx') },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), productBundleHasNoPrototype(), prototypeAtRoot()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    rollupOptions: {
      input: { app: 'index.html', prototype: 'prototype.html', gallery: 'gallery.html' },
    },
  },
  server: {
    proxy: {
      '/api': `http://127.0.0.1:${env.NIGHTDOKK_BACKEND_PORT ?? '8000'}`,
    },
  },
  test: {
    exclude: [...configDefaults.exclude, 'e2e/**'],
    globals: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'logic',
          include: ['src/**/*.test.ts', '*.test.js'],
          environment: 'node',
          css: true,
          setupFiles: './src/test/properties.ts',
        },
      },
      {
        extends: true,
        test: { name: 'ui', include: ['src/**/*.test.tsx'], environment: 'jsdom', setupFiles: './src/test/setup.ts' },
      },
    ],
  },
});
