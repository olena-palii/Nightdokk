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
