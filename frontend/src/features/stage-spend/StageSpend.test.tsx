import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatMinutes, formatTokens } from '@/domain/format';
import { stageSpend } from '@/domain/stageSpend';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import { StageSpend } from './StageSpend';

describe('StageSpend', () => {
  it('gives each profile its cost next to its bar, without run or minute details', () => {
    render(
      <PrototypeStoreProvider>
        <StageSpend runs={INITIAL_RUNS} />
      </PrototypeStoreProvider>,
    );
    const list = screen.getByRole('list', { name: 'Tokens per accepted change by profile' });
    const rows = within(list).getAllByRole('listitem');
    const spend = stageSpend(INITIAL_RUNS);
    expect(rows).toHaveLength(spend.length);
    for (const { profile, tokensPerAccepted } of spend) {
      const row = within(list)
        .getByRole('img', { name: (label) => label.startsWith(`${profile}:`) })
        .closest('li');
      expect(row).toHaveTextContent(formatTokens(tokensPerAccepted ?? 0));
    }
    expect(screen.queryByText(/minutes|accepted ·|\d failed|issue you fixed/)).not.toBeInTheDocument();
  });

  it('gives each chart its own legend', () => {
    render(
      <PrototypeStoreProvider>
        <StageSpend runs={INITIAL_RUNS} />
      </PrototypeStoreProvider>,
    );
    const parts = (name: string) =>
      within(screen.getByRole('list', { name }))
        .getAllByRole('listitem')
        .map((item) => item.textContent);
    expect(parts('Tokens parts')).toEqual(['Work', 'Checks', 'Agent review']);
    expect(parts('Time parts')).toEqual(['Work', 'Checks', 'Agent review', 'Waiting for you']);
  });

  it('gives each profile the time of one accepted change, with the wait for the owner as a part', () => {
    render(
      <PrototypeStoreProvider>
        <StageSpend runs={INITIAL_RUNS} />
      </PrototypeStoreProvider>,
    );
    const list = screen.getByRole('list', { name: 'Time per accepted change by profile' });
    for (const { profile, minutesPerAccepted } of stageSpend(INITIAL_RUNS)) {
      const bar = within(list).getByRole('img', { name: (label) => label.startsWith(`${profile}:`) });
      expect(bar).toHaveAccessibleName(expect.stringContaining('Waiting for you'));
      expect(bar.closest('li')).toHaveTextContent(formatMinutes(minutesPerAccepted ?? 0));
    }
  });
});
