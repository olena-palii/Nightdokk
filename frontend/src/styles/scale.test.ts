import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const OWN_VALUES = new Set(['scale.css']);

const SPACING = /^\s*((?:padding|margin)[a-z-]*|gap|row-gap|column-gap)\s*:\s*([^;]+);/gm;
const RADIUS = /^\s*(border(?:-[a-z]+){0,2}-radius)\s*:\s*([^;]+);/gm;
const RAW_PX = /(?<![\w.-])-?\d*\.?\d+px/g;

function rawSpacing(css: string): string[] {
  return [...css.matchAll(SPACING)]
    .map(([, property = '', value = '']) => ({ property, value }))
    .filter(({ value }) => hasRawPx(value))
    .map(({ property, value }) => `${property}: ${value}`);
}

function hasRawPx(value: string): boolean {
  return value.search(RAW_PX) >= 0;
}

function rawRadii(css: string): string[] {
  return [...css.matchAll(RADIUS)]
    .map(([, property = '', value = '']) => ({ property, value, sizes: new Set(value.match(RAW_PX)) }))
    .filter(({ sizes }) => sizes.size > 0)
    .map(({ property, value }) => `${property}: ${value}`);
}

function rawDeclarations(css: string): string[] {
  return [...rawSpacing(css), ...rawRadii(css)];
}

describe('the shell CSS', () => {
  const files = readdirSync(HERE).filter((name) => name.endsWith('.css') && !OWN_VALUES.has(name));

  it.each(files)('%s spaces and rounds through the scale in scale.css, with no raw px', (name) => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    expect(rawDeclarations(readFileSync(join(HERE, name), 'utf8'))).toEqual([]);
  });

  it('keeps the spacing steps on the 4px grid', () => {
    const scale = readFileSync(join(HERE, 'scale.css'), 'utf8');
    const steps = [...scale.matchAll(/--space-[\w-]+:\s*([\d.]+)rem/g)].map(([, rem]) => Number(rem) * 16);
    expect(steps.length).toBeGreaterThan(5);
    expect(steps.filter((px) => px % 4 !== 0)).toEqual([]);
  });
});
