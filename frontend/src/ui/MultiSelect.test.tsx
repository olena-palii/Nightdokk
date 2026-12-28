import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { MultiSelect } from './MultiSelect';

const OPTIONS = [
  { value: 'red', label: 'Red', count: 4 },
  { value: 'green', label: 'Green', count: 0 },
  { value: 'blue', label: 'Blue' },
] as const;

function Harness() {
  const [values, setValues] = useState<('red' | 'green' | 'blue')[]>(['blue']);
  return (
    <>
      <MultiSelect label="Colors" values={values} options={OPTIONS} onChange={setValues} />
      <output>{values.join(',')}</output>
    </>
  );
}

describe('MultiSelect', () => {
  it('stays open while several boxes are ticked, and keeps the values in the order of the options', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Colors 1 of 3' }));
    expect(screen.getByRole('checkbox', { name: 'Blue' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Green 0' })).not.toBeChecked();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Red 4' }));
    expect(screen.getByRole('status')).toHaveTextContent('red,blue');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Blue' }));
    expect(screen.getByRole('status')).toHaveTextContent(/^red$/);
    expect(screen.getByRole('button', { name: 'Colors 1 of 3' })).toHaveAttribute('aria-expanded', 'true');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
