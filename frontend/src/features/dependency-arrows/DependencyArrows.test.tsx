import { render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DependencyArrows, type Dependency } from './DependencyArrows';

const DEPENDENCIES: Dependency[] = [{ from: 'first', to: 'second', adjacent: true }];

function Cards({ top }: { top: number }) {
  return (
    <div>
      <div data-plan-card="first" data-left={0} data-top={top} />
      <div data-plan-card="second" data-left={300} data-top={top} />
      <DependencyArrows dependencies={DEPENDENCIES} paths={null} />
    </div>
  );
}

afterEach(() => vi.restoreAllMocks());

it('moves an arrow with its cards when they change places and nothing else changes', () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return new DOMRect(Number(this.dataset['left'] ?? 0), Number(this.dataset['top'] ?? 0), 200, 40);
  });
  const { container, rerender } = render(<Cards top={0} />);
  const arrow = () => container.querySelector('path[marker-end]')?.getAttribute('d');
  expect(arrow()).toBe('M200.0 20.0L299.0 20.0');
  rerender(<Cards top={100} />);
  expect(arrow()).toBe('M200.0 120.0L299.0 120.0');
});
