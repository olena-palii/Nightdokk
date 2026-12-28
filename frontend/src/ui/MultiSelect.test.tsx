import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { MultiSelect } from './MultiSelect';

const OPTIONS = ['data', 'infra', 'ui'].map((value) => ({ value, label: value }));

function Harness() {
  const [values, setValues] = useState<string[]>([]);
  return <MultiSelect aria-label="Area" anyLabel="Any area" values={values} options={OPTIONS} onChange={setValues} />;
}

const chosen = () => screen.queryAllByRole('option', { selected: true }).map((option) => option.textContent);
const ticked = () =>
  screen
    .getAllByRole('option')
    .filter((option) => option.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked)
    .map((option) => option.textContent);

it('stays open while the user adds and removes values, and shows them when closed', () => {
  render(<Harness />);
  const trigger = screen.getByRole('combobox', { name: 'Area' });
  expect(trigger).toHaveTextContent('Any area');
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('option', { name: 'ui' }));
  fireEvent.click(screen.getByRole('option', { name: 'data' }));
  expect(chosen()).toEqual(['data', 'ui']);
  expect(ticked()).toEqual(['data', 'ui']);
  fireEvent.keyDown(trigger, { key: 'Escape' });
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  expect(trigger).toHaveTextContent('data +1');
  expect(trigger).toHaveAttribute('title', 'data, ui');

  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('option', { name: 'data' }));
  expect(chosen()).toEqual(['ui']);
  expect(trigger).toHaveTextContent('ui');
});

it('selects all and none, and shows a minus while only some are chosen', () => {
  render(<Harness />);
  const trigger = screen.getByRole('combobox', { name: 'Area' });
  fireEvent.click(trigger);
  const all = screen.getByRole('option', { name: 'Select all' });
  const box = all.querySelector<HTMLInputElement>('input[type="checkbox"]');
  const state = () => ({ checked: box?.checked, partly: box?.indeterminate });
  expect(state()).toEqual({ checked: false, partly: false });
  fireEvent.click(screen.getByRole('option', { name: 'infra' }));
  expect(state()).toEqual({ checked: false, partly: true });
  fireEvent.click(all);
  expect(state()).toEqual({ checked: true, partly: false });
  expect(ticked()).toEqual(['Select all', 'data', 'infra', 'ui']);
  expect(trigger).toHaveTextContent('Any area');
  fireEvent.click(all);
  expect(ticked()).toEqual([]);
});

it('works from the keyboard, and typing a letter opens the list without choosing', () => {
  render(<Harness />);
  const trigger = screen.getByRole('combobox', { name: 'Area' });
  fireEvent.keyDown(trigger, { key: 'i' });
  expect(chosen()).toEqual([]);
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.keyDown(trigger, { key: ' ' });
  expect(chosen()).toEqual(['infra', 'ui']);
});

it('tells an option without a value from Select all', () => {
  const onChange = vi.fn();
  const options = [{ value: '', label: 'No area' }, ...OPTIONS];
  render(<MultiSelect aria-label="Area" anyLabel="Any area" values={['']} options={options} onChange={onChange} />);
  fireEvent.click(screen.getByRole('combobox', { name: 'Area' }));
  expect(ticked()).toEqual(['No area']);
  fireEvent.click(screen.getByRole('option', { name: 'No area' }));
  expect(onChange).toHaveBeenLastCalledWith([]);
  fireEvent.click(screen.getByRole('option', { name: 'Select all' }));
  expect(onChange).toHaveBeenLastCalledWith(['', 'data', 'infra', 'ui']);
});

it('shows Select all as empty while the only chosen value is no longer an option', () => {
  render(<MultiSelect aria-label="Area" anyLabel="Any area" values={['gone']} options={OPTIONS} onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('combobox', { name: 'Area' }));
  const all = screen.getByRole('option', { name: 'Select all' });
  expect(all.querySelector<HTMLInputElement>('input[type="checkbox"]')?.indeterminate).toBe(false);
});
