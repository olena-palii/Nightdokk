import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AxisLabels } from './AxisLabels';
import { clearOfEachOther, type LabelBox } from './axisLayout';

const LABEL_WIDTH = 44;
const GAP = 4;
const labels = Array.from({ length: 14 }, (_, index) => ({ key: String(index), text: `${String(index + 1)} Dec` }));

let width = 320;
let resize = () => {};

class SteppedObserver {
  constructor(callback: () => void) {
    resize = callback;
  }
  observe() {}
  disconnect() {}
}

function shownBoxes(row: HTMLElement): LabelBox[] {
  const pitch = (width - GAP * (labels.length - 1)) / labels.length + GAP;
  return [...row.querySelectorAll('time')].flatMap((label, index) => {
    if (label.classList.contains('invisible')) return [];
    const centre = index * pitch + (pitch - GAP) / 2;
    return [{ index, left: centre - LABEL_WIDTH / 2, right: centre + LABEL_WIDTH / 2 }];
  });
}

describe('AxisLabels', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps the shown labels apart as the chart steps from 320 to 720 px', () => {
    vi.stubGlobal('ResizeObserver', SteppedObserver);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => DOMRect.fromRect({ width: LABEL_WIDTH }));
    vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ columnGap: `${String(GAP)}px` }) as CSSStyleDeclaration);
    const { container } = render(<AxisLabels labels={labels} />);
    const row = container.querySelector<HTMLElement>('[data-axis-labels]');
    if (!row) throw new Error('no label row');
    const counts: number[] = [];
    for (width = 320; width <= 720; width += 40) {
      act(() => resize());
      const boxes = shownBoxes(row);
      counts.push(boxes.length);
      expect(clearOfEachOther(boxes), `${String(width)}px`).toBe(true);
    }
    expect(Math.min(...counts)).toBeLessThan(Math.max(...counts));
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    vi.unstubAllGlobals();
  });
});
