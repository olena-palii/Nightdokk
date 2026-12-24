import { expect, it } from 'vitest';
import config from './vite.config';

const pagesIn = (mode) => config({ command: 'build', mode }).build.rollupOptions.input;

it('builds the prototype alone, without the product and the gallery, to share it with another device', () => {
  expect(pagesIn('prototype')).toEqual({ prototype: 'prototype.html' });
  expect(Object.keys(pagesIn('production'))).toEqual(['app', 'prototype', 'gallery']);
});
