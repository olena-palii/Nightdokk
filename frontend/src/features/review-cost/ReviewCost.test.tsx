import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { ReviewCost } from './ReviewCost';

const renderPage = () =>
  render(
    <PrototypeStoreProvider>
      <ReviewCost />
    </PrototypeStoreProvider>,
  );
const barsOf = (title: string) => within(screen.getByRole('region', { name: title })).getAllByRole('button', { name: /^Pull request #/ });

it('counts per changed line first and switches only the chart whose switch is used', () => {
  renderPage();
  const switchTo = (title: string, name: string) =>
    fireEvent.click(within(screen.getByRole('group', { name: `Count in ${title}` })).getByRole('button', { name }));
  expect(
    screen.getByText(/Gemini Helium used 10\.5 times as many tokens per changed line as Codex Astra\. Too few reviews by Codex/),
  ).toBeVisible();
  switchTo('Steps', 'Total');
  expect(screen.getByRole('list', { name: 'Steps in steps, oldest first' })).toBeVisible();
  expect(screen.getByRole('list', { name: 'First reviews in tokens per changed line, oldest first' })).toBeVisible();
  expect(screen.getByText(/used 10\.5 times as many tokens per changed line/)).toBeVisible();
  switchTo('Which model reviews cheaper?', 'Per review');
  expect(screen.getByText(/used 11\.9 times as many tokens per review/)).toBeVisible();
  expect(screen.getByRole('list', { name: 'First reviews in tokens per changed line, oldest first' })).toBeVisible();
  switchTo('Steps', 'Per changed line');
  expect(screen.getByRole('list', { name: 'Steps in steps per changed line, oldest first' })).toBeVisible();
});

it('puts every review in the first or the repeat chart and every pull request in one bar of its own', () => {
  renderPage();
  expect(barsOf('First reviews')).toHaveLength(14);
  expect(barsOf('Repeat reviews')).toHaveLength(12);
  expect(barsOf('Whole pull request')).toHaveLength(14);
  expect(barsOf('Steps')).toHaveLength(26);
});

it('counts the reviews of each pull request by model', () => {
  renderPage();
  const bars = barsOf('Number of reviews');
  expect(bars).toHaveLength(14);
  expect(bars.at(-1)).toHaveAccessibleName(
    /^Pull request #67: Areas docs backend, Pull request size 360 lines added, 19 removed in 13 files, Gemini Helium 2, Codex Astra 2, Together 4 reviews/,
  );
});

it('compares small, medium and large changes for each model that reviewed them', () => {
  renderPage();
  const modelsOf = (size: string) =>
    within(screen.getByRole('region', { name: size }))
      .getAllByRole('button')
      .map((bar) => bar.getAttribute('aria-label')?.split(':')[0]);
  expect(modelsOf('Small changes')).toEqual(['Gemini Helium', 'Codex Astra']);
  expect(modelsOf('Large changes')).toEqual(['Gemini Helium']);
});

it('explains a bar while the pointer is on it', () => {
  renderPage();
  const bar = within(screen.getByRole('region', { name: 'First reviews' })).getByRole('button', { name: /^Pull request #62/ });
  expect(screen.queryByRole('tooltip', { hidden: true })).not.toBeInTheDocument();
  fireEvent.mouseEnter(bar);
  expect(screen.getByRole('tooltip', { hidden: true })).toHaveTextContent('Together397k tokens per line');
  expect(screen.getByRole('tooltip', { hidden: true })).toHaveTextContent('Pull request size+1 −1 · 1 file');
  expect(screen.getByRole('tooltip', { hidden: true })).toHaveTextContent(/Finished\d+ Dec, \d\d:\d\d/);
  fireEvent.mouseLeave(bar);
  expect(screen.queryByRole('tooltip', { hidden: true })).not.toBeInTheDocument();
});

it('gives the steps, the time and the tokens of a model in the unit of the switch', () => {
  renderPage();
  const comparison = screen.getByRole('region', { name: 'Which model reviews cheaper?' });
  const model = () => within(comparison).getByRole('button', { name: /^Codex Astra/ });
  expect(model()).toHaveAccessibleName(/Changed lines 1,113 in 4 reviews, Steps per line 0\.02, Time per line 0\.07s, .*tokens per line$/);
  fireEvent.click(within(comparison).getByRole('button', { name: 'Per review' }));
  expect(model()).toHaveAccessibleName(
    /Changed lines 1,113 in 4 reviews, Steps per review 4\.5, Time per review 20s, .*tokens per review$/,
  );
});

it('starts with the findings and names the groups that have few reviews', () => {
  renderPage();
  const cards = within(screen.getByRole('region', { name: 'What the reviews show' }));
  const card = (name: string) => cards.getByRole('listitem', { name });
  expect(card('Costliest model per review')).toHaveTextContent('Gemini Helium1.28M tokens, 11.9 times Codex Astra');
  expect(card('Costliest size per line')).toHaveTextContent('Small changes22k tokens, 11.1 times Large');
  expect(card('Costliest size per review')).toHaveTextContent('Large changes2.18M tokens, 2.8 times Small');
  expect(card('Reviewed most often')).toHaveTextContent('Large changes3.0 reviews each');
  expect(card('Reviewed most often')).toHaveTextContent('Few reviews yet: Large.');
  expect(card('Costliest area per pull request')).toHaveTextContent('Backend2.98M tokens, 1.8 times Data');
});
