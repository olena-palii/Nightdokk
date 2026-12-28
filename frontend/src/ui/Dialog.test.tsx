import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Dialog } from './Dialog';
import { NumberField } from './NumberField';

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

it('leaves the first Escape to a number that is being typed', () => {
  const onClose = vi.fn();
  render(
    <Dialog open title="Example" onClose={onClose}>
      <NumberField aria-label="Rounds" label="Rounds" value={3} onChange={() => undefined} />
    </Dialog>,
  );
  const field = screen.getByRole('spinbutton', { name: 'Rounds' });
  fireEvent.change(field, { target: { value: '7' } });
  fireEvent.keyDown(field, { key: 'Escape' });
  expect(field).toHaveValue('3');
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});
