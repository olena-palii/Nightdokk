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
    ['a half circle at the loose end of a line', 'M12 13L12 20A2 2 0 0 0 16 20'],
    ['both halves of a heart', 'M8.62 9.8A2.25 2.25 0 1 1 12 6.836A2.25 2.25 0 1 1 15.38 9.802L12 13Z'],
    ['a curve that stands alone', 'M4 16C2.9 16 2 15.1 2 14'],
    ['a small arc that stands alone', 'M10 21A2 2 0 0 0 13 21'],
  ])('keeps %s', (_, d) => {
    expect(drawn(d)).toEqual([d]);
  });

  it('turns the half circle at the end of a bar into a square end', () => {
    expect(drawn('M8 6h8a2 2 0 0 0 0-4H8')).toEqual(['M8 6L16 6L18 6L18 2L16 2L8 2']);
  });

  it('turns a half circle that is marked as the larger arc into a square end', () => {
    expect(drawn('M15 7h2a5 5 0 1 1 0 10h-2')).toEqual(['M15 7L17 7L22 7L22 17L17 17L15 17']);
  });

  it('squares corners that are drawn as curves, in both directions', () => {
    expect(drawn('M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10')).toEqual(['M4 16L2 16L2 14L2 4L2 2L4 2L14 2']);
    expect(drawn('M14 2H4c-1.1 0-2 .9-2 2v10')).toEqual(['M14 2L4 2L2 2L2 4L2 14']);
  });

  it('squares curved corners of a tilted shape', () => {
    expect(drawn('M2 2L6 6C7.104 7.104 7.104 8.896 6 10L2 14')).toEqual(['M2 2L6 6L8 8L6 10L2 14']);
  });

  it('squares a wide bend between two lines', () => {
    expect(drawn('M20 18v-2a4 4 0 0 0-4-4H4')).toEqual(['M20 18L20 16L20 12L16 12L4 12']);
  });

  it('makes the half circle as high as drawn when its radius is too small for its ends', () => {
    expect(drawn('M8 6h8a1 1 0 0 0 0-4H8')).toEqual(['M8 6L16 6L18 6L18 2L16 2L8 2']);
  });

  it.each([
    ['its end', 'M4 4h10v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z', 'M4 4L14 4L14 12L14 14L12 14L6 14L4 14L4 12Z'],
    ['its start, without a closing command', 'M4 6a2 2 0 0 1 2-2h8v10H4V6', 'M4 6L4 4L6 4L14 4L14 14L4 14L4 6Z'],
    ['its last corner, without a closing command', 'M6 4h8v10H4V6a2 2 0 0 1 2-2', 'M6 4L14 4L14 14L4 14L4 6L4 4L6 4Z'],
  ])('squares every corner of a closed shape, also at %s', (_, d, sharp) => {
    expect(drawn(d)).toEqual([sharp]);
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

  it('keeps a short dash as long as its line', () => {
    expect(sharpenIcon([path('M8 12v-1')]).parts).toEqual([path('M8 12L8 11')]);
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
