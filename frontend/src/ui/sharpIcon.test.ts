import { describe, expect, it } from 'vitest';
import { sharpenIcon, type IconPart } from './sharpIcon';

const path = (d: string): IconPart => ['path', { d, key: 'one' }];
const drawn = (d: string) => sharpenIcon([path(d)]).parts.map(([, attributes]) => attributes.d);

describe('the sharp shape of a library icon', () => {
  it('turns a rounded corner between two lines into a square one', () => {
    expect(drawn('M4 10V6a2 2 0 0 1 2-2h8')).toEqual(['M4 10L4 6L4 4L6 4L14 4']);
  });

  it('reads flags that are written without spaces', () => {
    expect(drawn('M4 10V6a2 2 0 012-2h8')).toEqual(['M4 10L4 6L4 4L6 4L14 4']);
  });

  it.each([
    ['a circle', 'M4 12A8 8 0 0 1 20 12'],
    ['a small circle', 'M4 12A2 2 0 0 0 8 12A2 2 0 0 0 4 12Z'],
    ['a wide bend that runs into another bend', 'M4 4L4 8A4 4 0 0 0 8 12A6 6 0 0 0 14 6L14 4'],
    ['a small arc that stands alone', 'M10 21A2 2 0 0 0 13 21'],
  ])('keeps %s', (_, d) => {
    expect(drawn(d)).toEqual([d]);
  });

  it('turns the half circle at the end of a bar into a square end', () => {
    expect(drawn('M8 6h8a2 2 0 0 0 0-4H8')).toEqual(['M8 6L16 6L18 6L18 2L16 2L8 2']);
  });

  it('squares a wide bend between two lines', () => {
    expect(drawn('M20 18v-2a4 4 0 0 0-4-4H4')).toEqual(['M20 18L20 16L20 12L16 12L4 12']);
  });

  it('squares a box', () => {
    const box: IconPart = ['rect', { width: 18, height: 12, x: 3, y: 6, rx: 2, ry: 2, key: 'box' }];
    expect(sharpenIcon([box]).parts).toEqual([['rect', { width: 18, height: 12, x: 3, y: 6, key: 'box' }]]);
  });

  it('draws a dot on its own, so it stays visible when lines have flat ends', () => {
    const { parts } = sharpenIcon([path('M12 8v4M12 16h.01')]);
    expect(parts.map(([, { d, className }]) => ({ d, className }))).toEqual([
      { d: 'M12 8L12 12', className: undefined },
      { d: 'M12 16L12.01 16', className: 'icon-dot' },
    ]);
  });

  it('keeps a dot that the library draws as a line', () => {
    const line = (y2: number, x2: number): IconPart => ['line', { x1: 12, y1: 8, x2, y2, key: 'line' }];
    expect(sharpenIcon([line(12, 12), line(8, 12.01)]).parts.map(([, { className }]) => className)).toEqual([undefined, 'icon-dot']);
  });

  it('shrinks an icon whose sharp corner would leave its frame', () => {
    expect(sharpenIcon([path('M20 12V4a2 2 0 0 1 2-2h1')]).transform).toBeUndefined();
    expect(sharpenIcon([path('M1 12V3a2 2 0 0 1 2-2h9')]).transform).toBe('translate(1.091 1.091) scale(0.909)');
  });
});
