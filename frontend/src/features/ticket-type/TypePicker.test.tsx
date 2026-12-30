import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TypePicker } from './TypePicker';

it('says on the icon why the type cannot change, and offers a choice when it can', () => {
  const reason = 'ND-25 has 2 tasks. Take them out of the story first.';
  const picker = { type: 'story', title: 'Search', iconOnly: true, onChange: vi.fn() } as const;
  const { rerender } = render(<TypePicker {...picker} types={['story']} fixedBecause={reason} />);
  expect(screen.getByRole('img', { name: 'Story' })).toHaveAttribute('title', reason);
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  rerender(<TypePicker {...picker} types={['task', 'story']} fixedBecause={null} />);
  expect(screen.getByRole('combobox', { name: 'Type of Search' })).toBeInTheDocument();
  expect(screen.getByRole('img', { name: 'Story' })).toHaveAttribute('title', 'Story');
});
