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
const barsOf = (title: string) => within(screen.getByRole('region', { name: title })).getAllByRole('button', { name: /^PR #/ });

it('counts per changed line first and switches only the chart whose switch is used', () => {
  renderPage();
  const switchTo = (title: string, name: string) =>
    fireEvent.click(within(screen.getByRole('group', { name: `Count in ${title}` })).getByRole('button', { name }));
  const models = () => screen.getByRole('list', { name: 'Cost by model' }).textContent;
  expect(models()).toBe('Gemini Helium · 22 reviews4kCodex Astra · 4 reviews385');
  switchTo('Steps', 'Total');
  expect(screen.getByRole('list', { name: 'Steps in steps, oldest first' })).toBeVisible();
  expect(screen.getByRole('list', { name: 'First reviews in tokens per changed line, oldest first' })).toBeVisible();
  expect(models()).toBe('Gemini Helium · 22 reviews4kCodex Astra · 4 reviews385');
  switchTo('Which model reviews cheaper?', 'Per review');
  expect(models()).toBe('Gemini Helium · 22 reviews1.28MCodex Astra · 4 reviews107k');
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
    /^PR #67: Areas docs backend, PR size L, 360 lines added, 19 removed in 13 files, Gemini Helium 2, Codex Astra 2, Together 4 reviews, Tokens 3\.56M, Tokens per review 890k, Last finished/,
  );
});

it('compares small, medium and large changes for each model that reviewed them', () => {
  renderPage();
  const modelsOf = (size: string) =>
    within(screen.getByRole('region', { name: size }))
      .getAllByRole('button')
      .map((bar) => bar.getAttribute('aria-label')?.split(':')[0]);
  expect(modelsOf('Small PRs')).toEqual(['Gemini Helium', 'Codex Astra']);
  expect(modelsOf('Large PRs')).toEqual(['Gemini Helium']);
});

it('explains a bar while the pointer is on it', () => {
  renderPage();
  const bar = within(screen.getByRole('region', { name: 'First reviews' })).getByRole('button', { name: /^PR #62/ });
  expect(screen.queryByRole('tooltip', { hidden: true })).not.toBeInTheDocument();
  fireEvent.mouseEnter(bar);
  expect(screen.getByRole('tooltip', { hidden: true })).toHaveTextContent('Together397k tokens per line');
  expect(screen.getByRole('tooltip', { hidden: true })).toHaveTextContent('PR size+1 −1 · 1 fileXS');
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
  expect(card('Most expensive model per review')).toHaveTextContent('Gemini Helium1.28M tokens per review×11.9 vs Codex Astra');
  expect(card('Most expensive size per line')).toHaveTextContent(
    'Small PRs18k tokens per line×9.0 vs Large PRsSmall PRs18kMedium PRs3.3kLarge PRs1.9k',
  );
  expect(card('Most expensive size per review')).toHaveTextContent('Large PRs2.18M tokens per review×3.0 vs Small PRs');
  expect(card('Most reviews per PR')).toHaveTextContent('Large PRs3.0 reviews per PR on average×1.9 vs Small PRs');
  expect(card('Most expensive area per PR')).toHaveTextContent('Backend2.98M tokens per PR×1.8 vs Data');
  expect(cards.getByText(/Fewer than 5 reviews so far: Codex Astra, large PRs, Data area\.$/)).toBeVisible();
});
