import { expect, it } from 'vitest';
import config from './vite.config';

const pagesIn = (mode) => config({ command: 'build', mode }).build.rollupOptions.input;

it('builds the prototype alone, without the product and the gallery, to share it with another device', () => {
  expect(pagesIn('prototype')).toEqual({ prototype: 'prototype.html' });
  expect(pagesIn('product')).toEqual({ app: 'index.html' });
  expect(Object.keys(pagesIn('production'))).toEqual(['app', 'prototype', 'gallery']);
});

it('tells the backend who asked and under which name, so a request from the network is not taken for a local one', () => {
  const proxy = config({ command: 'serve', mode: 'development' }).server.proxy['/api'];
  expect(proxy).toMatchObject({ xfwd: true });
  expect(proxy).not.toHaveProperty('changeOrigin');
});
