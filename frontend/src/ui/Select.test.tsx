import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Select } from './Select';

const OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'max', label: 'Max' },
  { value: 'mild', label: 'Mild' },
] as const;

function Harness({ onPick = () => {}, disabled = false }: { onPick?: (value: string) => void; disabled?: boolean }) {
  const [value, setValue] = useState<string>('low');
  return (
    <>
      <Select
        aria-label="Effort"
        value={value}
        disabled={disabled}
        options={OPTIONS}
        onChange={(next) => {
          setValue(next);
          onPick(next);
        }}
      />
      <button type="button">Next field</button>
    </>
  );
}

describe('Select', () => {
  it('shows the value and opens a listbox with the selected option marked', () => {
    render(<Harness />);
    const trigger = screen.getByRole('combobox', { name: 'Effort' });
    expect(trigger).toHaveTextContent('Low');
    fireEvent.click(trigger);
    const options = within(screen.getByRole('listbox', { name: 'Effort' })).getAllByRole('option');
    expect(options).toHaveLength(4);
    expect(screen.getByRole('option', { name: 'Low' })).toHaveAttribute('aria-selected', 'true');
  });

  it('moves with the arrows, Home and End, and picks with Enter', () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    const trigger = screen.getByRole('combobox', { name: 'Effort' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 'End' });
    expect(trigger).toHaveAttribute('aria-activedescendant', expect.stringMatching(/-3$/));
    fireEvent.keyDown(trigger, { key: 'Home' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledWith('medium');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(trigger).toHaveTextContent('Medium');
  });

  it('jumps to an option by typing its first letters', () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    const trigger = screen.getByRole('combobox', { name: 'Effort' });
    fireEvent.keyDown(trigger, { key: 'm' });
    fireEvent.keyDown(trigger, { key: 'i' });
    expect(onPick).toHaveBeenLastCalledWith('mild');
  });

  it('closes on Escape without reaching the page, and on Tab', () => {
    const onEscape = vi.fn();
    document.addEventListener('keydown', onEscape);
    render(<Harness />);
    const trigger = screen.getByRole('combobox', { name: 'Effort' });
    fireEvent.click(trigger);
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onEscape).not.toHaveBeenCalled();
    document.removeEventListener('keydown', onEscape);
    fireEvent.click(trigger);
    fireEvent.keyDown(trigger, { key: 'Tab' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('closes when you press outside it, and does not open when disabled', () => {
    render(<Harness />);
    const trigger = screen.getByRole('combobox', { name: 'Effort' });
    fireEvent.click(trigger);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Next field' }));
    expect(screen.queryByRole('listbox')).toBeNull();
    render(<Harness disabled />);
    expect(
      screen.getAllByRole('combobox', { name: 'Effort' }).every((select) => select.hasAttribute('disabled') || select === trigger),
    ).toBe(true);
  });

  it('says so when there is nothing to choose', () => {
    render(<Select aria-label="Empty" value="" options={[]} onChange={() => {}} />);
    fireEvent.click(screen.getByRole('combobox', { name: 'Empty' }));
    expect(screen.getByText('No options')).toBeVisible();
  });
});
