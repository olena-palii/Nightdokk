import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { chooseValue } from '@/test/select';
import { InstructionsEditor } from './DefinitionMeta';

const first = { number: 1, text: 'Read the task.', main: false };
const second = { number: 2, text: 'Read the task.\nRun the tests.', main: true };
const versions = [first, second, { number: 3, text: 'Read the task.\nRun the tests.\nReport what failed.', main: false }];

function open(shown = second, list = versions, onSaveNew = vi.fn(), onSaveCurrent = vi.fn()) {
  render(<InstructionsEditor fileName="coder.md" versions={list} shown={shown} onSaveNew={onSaveNew} onSaveCurrent={onSaveCurrent} />);
}

function edit(shown = second, onSaveNew = vi.fn(), onSaveCurrent = vi.fn()) {
  open(shown, versions, onSaveNew, onSaveCurrent);
  fireEvent.click(screen.getByRole('button', { name: 'Edit instructions' }));
  return within(screen.getByRole('region', { name: 'Comparison' }));
}

const type = (value: string) => fireEvent.change(screen.getByLabelText('Instructions'), { target: { value } });

it('compares an edit with the version it started from and counts the lines as you type', () => {
  const comparison = edit();
  expect(screen.getByLabelText('Compare with')).toHaveAttribute('data-value', '2');
  expect(comparison.getByText(/no difference/)).toBeVisible();
  type('Read the task.\nRun every test.');
  expect(comparison.getByText('1 added')).toBeVisible();
  expect(comparison.getByText('1 removed')).toBeVisible();
  const lines = within(comparison.getByRole('list', { name: 'Changed lines' }));
  expect(lines.getByText('Run the tests.')).toBeVisible();
  expect(lines.getByText('Run every test.')).toBeVisible();
});

it('compares the same edit with any other version you choose', () => {
  const comparison = edit();
  type('Read the task.\nRun every test.');
  chooseValue(screen.getByLabelText('Compare with'), '1');
  expect(comparison.getByText('1 added')).toBeVisible();
  expect(comparison.getByText('0 removed')).toBeVisible();
  expect(comparison.getByText(/v1 to your edit/)).toBeVisible();
});

it('saves the edit as a new version or into the shown one, and neither while nothing changed', () => {
  const onSaveNew = vi.fn();
  const onSaveCurrent = vi.fn();
  edit(second, onSaveNew, onSaveCurrent);
  expect(screen.getByRole('button', { name: 'Save as new main version' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Save to v2' })).toBeDisabled();
  type('Read the task twice.');
  fireEvent.click(screen.getByRole('button', { name: 'Save to v2' }));
  expect(onSaveCurrent).toHaveBeenCalledWith('Read the task twice.');
  expect(onSaveNew).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Edit instructions' })).toBeVisible();
});

it('compares the version you read with the main one, from the older to the newer, or with any other', () => {
  open(versions[2]);
  const comparison = within(screen.getByRole('region', { name: 'Comparison' }));
  expect(screen.getByLabelText('Compare with')).toHaveAttribute('data-value', '2');
  expect(comparison.getByText(/v2 to v3/)).toBeVisible();
  expect(within(comparison.getByRole('list', { name: 'Changed lines' })).getByText('Report what failed.')).toBeVisible();
  chooseValue(screen.getByLabelText('Compare with'), '1');
  expect(comparison.getByText(/v1 to v3/)).toBeVisible();
  expect(comparison.getByText('2 added')).toBeVisible();
});

it('shows no difference while you read the main version', () => {
  open(second);
  expect(screen.getByLabelText('Compare with')).toHaveAttribute('data-value', '2');
  expect(screen.getByText('no difference')).toBeVisible();
});

it('switches to the edited version when you start to edit, and back to the main one on Cancel', () => {
  const comparison = edit(first);
  expect(screen.getByLabelText('Compare with')).toHaveAttribute('data-value', '1');
  expect(comparison.getByText(/v1 to your edit: no difference/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByLabelText('Compare with')).toHaveAttribute('data-value', '2');
  expect(screen.getByText(/v1 to v2/)).toBeVisible();
});

it('offers no comparison while you read the only version', () => {
  open(first, [first]);
  expect(screen.getByText('Read the task.')).toBeVisible();
  expect(screen.queryByLabelText('Compare with')).not.toBeInTheDocument();
});
