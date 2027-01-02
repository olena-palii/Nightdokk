import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ALWAYS_YOU } from '@/test/alwaysYou';
import { PrototypeApp } from './PrototypeShell';

function open(hash: string) {
  window.history.replaceState(null, '', hash);
  render(<PrototypeApp leadProfiles={ALWAYS_YOU} />);
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const region = (name: string) => screen.getByRole('region', { name });
const tell = (text: string) => {
  const chat = within(screen.getByRole('dialog'));
  fireEvent.change(chat.getByRole('textbox'), { target: { value: text } });
  fireEvent.click(chat.getByRole('button', { name: 'Send' }));
};
const text = () => within(screen.getByRole('article', { name: 'Text of the design' }));
const WIDE = window.innerWidth;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  window.innerWidth = WIDE;
});

it('opens a design that changed after the approval with only the changed parts', () => {
  open('#/designs/design-31');
  const comparison = within(region('Comparison'));
  expect(comparison.getByRole('button', { name: '6 parts without changes' })).toHaveAttribute('aria-expanded', 'false');
  expect(comparison.queryByRole('region', { name: 'Goal' })).not.toBeInTheDocument();

  expect(within(region('A mark on every point')).getByRole('slider', { name: 'Report, before and after' })).toBeVisible();
  expect(within(region('The proof under the point')).getByText('Renamed')).toBeVisible();
  expect(region('The proof under the point')).toHaveTextContent('Was “A link to the proof”');
  expect(within(region('A long list scrolls')).getByText('Removed')).toBeVisible();
  expect(within(region('Findings first')).getByText('New')).toBeVisible();

  click('6 parts without changes');
  expect(comparison.getByRole('region', { name: 'Goal' })).toHaveTextContent('I see in ten seconds');
});

it('keeps in each version its own picture', () => {
  open('#/designs/design-31');
  click(/^Version 1/);
  click('Show the text');
  expect(text().getByRole('table')).not.toHaveTextContent('Not checked');
  click(/^Version 2/);
  expect(text().getByRole('table')).toHaveTextContent('Not checked');
});

it('leads from a question to its part, also above the design on Home', () => {
  open('#/home/design/design-34');
  click('Part: One more folder');
  expect(document.activeElement).toHaveTextContent('A run that asks for another folder');
});

it('shows on a phone one part at a time, and goes to the part of a question', () => {
  window.innerWidth = 375;
  open('#/designs/design-34');
  click('One part at a time');
  expect(screen.getByRole('status')).toHaveTextContent('Part 1 of 2');
  expect(text().queryByRole('region', { name: 'One more folder' })).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Done when' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();

  click('Next');
  expect(screen.getByRole('status')).toHaveTextContent('Part 2 of 2');
  expect(text().getByRole('region', { name: 'One more folder' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

  fireEvent.click(screen.getByRole('tab', { name: /^Questions/ }));
  click('Part: The folders of a run');
  expect(screen.getByRole('status')).toHaveTextContent('Part 1 of 2');

  click('All parts');
  expect(text().getByRole('region', { name: 'One more folder' })).toBeVisible();
});

it('offers one part at a time only on a phone', () => {
  open('#/designs/design-34');
  expect(screen.queryByRole('button', { name: 'One part at a time' })).not.toBeInTheDocument();
});

it('does not write a part that grows over 100 words', () => {
  open('#/designs/design-34');
  click('Continue discussion');
  tell(`It also ${'really '.repeat(100)}matters.`);
  expect(screen.getByRole('dialog')).toHaveTextContent('The part “One more folder” is longer than 100 words.');
  expect(screen.getAllByRole('tab', { name: /^Versions/ }).at(-1)).toHaveTextContent('1');
});

it('still writes a change after answers that are longer than 100 words', () => {
  open('#/designs/design-34');
  fireEvent.click(screen.getByRole('tab', { name: /^Questions/ }));
  const long = 'really '.repeat(100);
  for (const box of screen.getAllByRole('textbox', { name: /^Answer to/ })) fireEvent.change(box, { target: { value: long } });
  click('Send 2 answers');
  click('Continue discussion');
  tell('It also lists the folders of a clone.');
  expect(screen.getByRole('dialog')).toHaveTextContent('I wrote that into Design');
});
