import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { TextComparison } from './TextComparison';

const lines = (count: number) => Array.from({ length: count }, (_, index) => `Line ${String(index + 1)}`).join('\n');
const shownLines = () => within(screen.getByRole('list', { name: 'Changed lines' })).getAllByRole('listitem');

it('shows the start of a very long change, and the rest on demand', () => {
  render(<TextComparison versions={[{ number: 1, text: 'Line 1', main: false }]} initial={1} text={lines(301)} shown={2} />);
  expect(screen.getByText('300 added')).toBeVisible();
  expect(shownLines()).toHaveLength(40);
  fireEvent.click(screen.getByRole('button', { name: 'Show 261 more lines' }));
  expect(shownLines()).toHaveLength(301);
});

it('counts every line behind a folded row that is not shown yet', () => {
  const same = lines(20);
  const before = `${same}\nend`;
  const after = `${lines(70).replaceAll('Line', 'New')}\n${same}\nlast`;
  render(<TextComparison versions={[{ number: 1, text: before, main: false }]} initial={1} text={after} shown={2} />);
  expect(shownLines()).toHaveLength(40);
  fireEvent.click(screen.getByRole('button', { name: 'Show 52 more lines' }));
  expect(screen.getByText('18 unchanged lines')).toBeVisible();
});

it('does not say that two versions are the same when only something else than the text may differ', () => {
  const versions = [{ number: 1, text: 'Line 1', main: false }];
  render(<TextComparison versions={versions} initial={1} text="Line 1" shown={2} renderChanges={() => <p>A new picture</p>} />);
  expect(screen.getByText('A new picture')).toBeVisible();
  expect(screen.queryByText(/no difference/)).not.toBeInTheDocument();
});

it('says that two versions of a text are the same', () => {
  render(<TextComparison versions={[{ number: 1, text: 'Line 1', main: false }]} initial={1} text="Line 1" shown={2} />);
  expect(screen.getByText(/no difference/)).toBeVisible();
});
