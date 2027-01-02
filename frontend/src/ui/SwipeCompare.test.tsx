import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SwipeCompare } from './SwipeCompare';

const drag = (scrolls: boolean) => {
  const { container } = render(<SwipeCompare label="Settings" before="Old" after="New" scrolls={scrolls} />);
  const handle = container.querySelector('[data-swipe-handle]') as HTMLElement;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 400, 200));
  fireEvent.pointerDown(handle, { pointerId: 1, clientX: 300 });
  fireEvent.pointerMove(handle, { pointerId: 1, clientX: 200 });
  fireEvent.pointerUp(handle, { pointerId: 1 });
  fireEvent.pointerMove(handle, { pointerId: 1, clientX: 450 });
  vi.restoreAllMocks();
  return screen.getByRole('slider', { name: 'Settings' });
};

it('follows the dragged handle of a picture that moves sideways, until it is let go', () => {
  expect(drag(true)).toHaveValue('25');
});

it('leaves the handle of a picture that does not move to the slider', () => {
  expect(drag(false)).toHaveValue('50');
});
