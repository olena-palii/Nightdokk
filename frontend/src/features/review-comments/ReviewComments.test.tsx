import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { ReviewComments } from './ReviewComments';

it('switches the figures and the table to one model, and keeps the chart of all models', () => {
  render(
    <PrototypeStoreProvider>
      <ReviewComments />
    </PrototypeStoreProvider>,
  );
  const results = within(screen.getByRole('region', { name: 'Do the comments get fixed?' }));
  const figure = (name: string) => results.getByRole('listitem', { name });
  const rowsOf = (model: string) => results.queryAllByRole('cell', { name: model }).length;
  const bars = () => within(screen.getByRole('region', { name: 'Number of comments' })).getAllByRole('button', { name: /^PR #/ });

  expect(figure('Efficiency')).toHaveTextContent('91%69 fixed of 76 answered');
  expect([rowsOf('Gemini Helium'), rowsOf('Codex Astra')]).toEqual([14, 3]);
  expect(bars()).toHaveLength(14);
  expect(bars().at(-1)).toHaveAccessibleName(
    /Gemini Helium 9, Codex Astra 11, Together 20 comments, Reviews 4, Tokens 3\.56M, Tokens per comment 178k, Last finished/,
  );
  expect(screen.getByRole('button', { name: /^PR #58:/ })).toHaveAccessibleName(
    /Together 0 comments, Reviews 1, Tokens 302k, Tokens per comment –/,
  );

  fireEvent.click(results.getByRole('button', { name: 'Codex Astra' }));
  expect(figure('Efficiency')).toHaveTextContent('94%16 fixed of 17 answered');
  expect(figure('Tokens per comment')).toHaveTextContent('21k429k tokens for 20 comments');
  expect([rowsOf('Gemini Helium'), rowsOf('Codex Astra')]).toEqual([0, 3]);
  expect(bars()).toHaveLength(14);
});
