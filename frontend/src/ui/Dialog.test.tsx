import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Dialog } from './Dialog';

it('closes on Escape while open, and ignores the key while closed', () => {
  const onClose = vi.fn();
  const { rerender } = render(
    <Dialog open title="Example" onClose={onClose}>
      Body
    </Dialog>,
  );
  expect(screen.getByRole('dialog', { name: 'Example' })).toBeInTheDocument();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);

  rerender(
    <Dialog open={false} title="Example" onClose={onClose}>
      Body
    </Dialog>,
  );
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});
