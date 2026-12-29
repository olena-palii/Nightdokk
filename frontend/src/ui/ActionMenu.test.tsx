import { fireEvent, render, screen } from '@testing-library/react';
import { Archive, Pin } from 'lucide-react';
import { expect, it, vi } from 'vitest';
import { ActionMenu } from './ActionMenu';

it('opens, moves with the arrows, and runs only the chosen action', () => {
  const onPin = vi.fn();
  const onArchive = vi.fn();
  render(
    <ActionMenu
      label="Actions"
      items={[
        { id: 'pin', label: 'Pin', icon: Pin, onSelect: onPin },
        { id: 'archive', label: 'Archive', icon: Archive, onSelect: onArchive },
      ]}
    />,
  );
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Actions' }));
  const pin = screen.getByRole('menuitem', { name: 'Pin' });
  const archive = screen.getByRole('menuitem', { name: 'Archive' });
  pin.focus();
  fireEvent.keyDown(pin, { key: 'ArrowDown' });
  expect(archive).toHaveFocus();
  fireEvent.click(archive);
  expect(onArchive).toHaveBeenCalledOnce();
  expect(onPin).not.toHaveBeenCalled();
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});
