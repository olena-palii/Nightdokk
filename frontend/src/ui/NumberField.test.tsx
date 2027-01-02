import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { NumberField, formatNumber } from './NumberField';

const SPACE = '\u00A0';

function Field({ initial = 2_000_000, step = 100_000, min = 10_000, blankZero = false, onValue = vi.fn() }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="tokens">Tokens per run</label>
      <NumberField
        id="tokens"
        label="Tokens per run"
        value={value}
        min={min}
        step={step}
        suffix="tokens"
        blankZero={blankZero}
        onChange={(next) => {
          setValue(next);
          onValue(next);
        }}
      />
    </>
  );
}

describe('NumberField', () => {
  it('stays empty at zero where zero means none, and goes back to empty when you clear it', () => {
    const onValue = vi.fn();
    render(<Field initial={0} min={0} blankZero onValue={onValue} />);
    const field = screen.getByRole('spinbutton', { name: 'Tokens per run' });
    expect(field).toHaveValue('');
    fireEvent.change(field, { target: { value: '500' } });
    fireEvent.blur(field);
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.blur(field);
    expect(onValue.mock.calls).toEqual([[500], [0]]);
    expect(field).toHaveValue('');
  });

  it('groups thousands with a space and drops trailing zeros after the point', () => {
    expect(formatNumber(2_000_000)).toBe(`2${SPACE}000${SPACE}000`);
    expect(formatNumber(2.5, 1)).toBe('2.5');
    expect(formatNumber(5, 1)).toBe('5');
    render(<Field />);
    expect(screen.getByRole('spinbutton', { name: 'Tokens per run' })).toHaveValue(`2${SPACE}000${SPACE}000`);
  });

  it('keeps the groups while you type, and passes the number on once, when you are done', () => {
    const onValue = vi.fn();
    render(<Field onValue={onValue} />);
    const field = screen.getByRole('spinbutton', { name: 'Tokens per run' });
    fireEvent.change(field, { target: { value: '35' } });
    fireEvent.change(field, { target: { value: '3500000' } });
    expect(field).toHaveValue(`3${SPACE}500${SPACE}000`);
    expect(onValue).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onValue).toHaveBeenCalledTimes(1);
    expect(onValue).toHaveBeenLastCalledWith(3_500_000);
    fireEvent.change(field, { target: { value: '4 50a0 000' } });
    fireEvent.blur(field);
    expect(onValue).toHaveBeenLastCalledWith(4_500_000);
  });

  it('puts the saved value back on Esc', () => {
    const onValue = vi.fn();
    render(<Field onValue={onValue} />);
    const field = screen.getByRole('spinbutton', { name: 'Tokens per run' });
    fireEvent.change(field, { target: { value: '900000' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(field).toHaveValue(`2${SPACE}000${SPACE}000`);
    fireEvent.blur(field);
    expect(onValue).not.toHaveBeenCalled();
  });

  it('steps with the buttons and the arrow keys, ten steps with Shift', () => {
    render(<Field />);
    const field = screen.getByRole('spinbutton', { name: 'Tokens per run' });
    fireEvent.click(screen.getByRole('button', { name: 'Increase Tokens per run' }));
    expect(field).toHaveAttribute('aria-valuenow', '2100000');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(field).toHaveAttribute('aria-valuenow', '2000000');
    fireEvent.keyDown(field, { key: 'ArrowUp', shiftKey: true });
    expect(field).toHaveAttribute('aria-valuenow', '3000000');
  });

  it('never steps below the minimum, and disables − there', () => {
    render(<Field initial={10_000} />);
    const decrease = screen.getByRole('button', { name: 'Decrease Tokens per run' });
    expect(decrease).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('spinbutton', { name: 'Tokens per run' }), { key: 'ArrowDown' });
    expect(screen.getByRole('spinbutton', { name: 'Tokens per run' })).toHaveAttribute('aria-valuenow', '10000');
  });

  it('marks a value below the minimum, does not pass it on, and puts the last one back on leaving', () => {
    const onValue = vi.fn();
    render(<Field onValue={onValue} />);
    const field = screen.getByRole('spinbutton', { name: 'Tokens per run' });
    fireEvent.change(field, { target: { value: '500' } });
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(onValue).not.toHaveBeenCalled();
    fireEvent.blur(field);
    expect(field).not.toHaveAttribute('aria-invalid');
    expect(field).toHaveValue(`2${SPACE}000${SPACE}000`);
  });

  it('takes a decimal point or comma when the step has decimals', () => {
    const onValue = vi.fn();
    render(<Field initial={5} step={0.5} min={0.5} onValue={onValue} />);
    const field = screen.getByRole('spinbutton', { name: 'Tokens per run' });
    fireEvent.change(field, { target: { value: '2,5' } });
    expect(field).toHaveValue('2.5');
    fireEvent.change(field, { target: { value: '2.55' } });
    expect(field).toHaveValue('2.5');
    fireEvent.blur(field);
    expect(onValue).toHaveBeenLastCalledWith(2.5);
  });
});
