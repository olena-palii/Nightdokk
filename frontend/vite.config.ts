import { env } from 'node:process';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { configDefaults, defineConfig } from 'vitest/config';
import { productBundleHasNoPrototype } from './vite.productBundle';

const PROTOTYPE_ONLY = 'prototype';
const PRODUCT_ONLY = 'product';

function prototypeAtRoot(): Plugin {
  return {
    name: 'prototype-at-root',
    apply: (_, { command, mode }) => command === 'serve' && mode === PROTOTYPE_ONLY,
    transformIndexHtml: { order: 'pre', handler: (html) => html.replace('/src/main.tsx', '/src/prototype/main.tsx') },
  };
}

function pagesOf(mode: string): Record<string, string> {
  if (mode === PROTOTYPE_ONLY) return { prototype: 'prototype.html' };
  if (mode === PRODUCT_ONLY) return { app: 'index.html' };
  return { app: 'index.html', prototype: 'prototype.html', gallery: 'gallery.html' };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), mode !== PROTOTYPE_ONLY && productBundleHasNoPrototype(), prototypeAtRoot()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    rollupOptions: {
      input: pagesOf(mode),
    },
  },
  server: {
    proxy: {
      '/api': { target: `http://127.0.0.1:${env.NIGHTDOKK_BACKEND_PORT ?? '8000'}`, xfwd: true },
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
}));
