import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import { PauseButton } from './PauseButton';

it('offers no pause for a session started in Claude Desktop', () => {
  const desktop = INITIAL_RUNS.find(({ id }) => id === 'desk-7f3a');
  const own = INITIAL_RUNS.find(({ id }) => id === 'session-57');
  if (!desktop || !own) throw new Error('a run is missing');
  const { rerender } = render(
    <PrototypeStoreProvider>
      <PauseButton run={own} />
    </PrototypeStoreProvider>,
  );
  expect(screen.getByRole('button', { name: /Pause/ })).toBeInTheDocument();
  rerender(
    <PrototypeStoreProvider>
      <PauseButton run={desktop} />
    </PrototypeStoreProvider>,
  );
  expect(screen.queryByRole('button', { name: /Pause/ })).toBeNull();
});
