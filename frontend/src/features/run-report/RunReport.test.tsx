import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import { RunReport } from './RunReport';

describe('RunReport', () => {
  it('renders the summary as Markdown, so code shows as code and not as backticks', () => {
    const base = INITIAL_RUNS.find((run) => run.id === 'run-103');
    if (!base) throw new Error('Missing run-103');
    const run = { ...base, review: { ...base.review, summary: 'Validates rows in `src/csv/validate.ts` before import.' } };
    render(
      <PrototypeStoreProvider>
        <RunReport run={run} />
      </PrototypeStoreProvider>,
    );
    expect(screen.getByText('src/csv/validate.ts').tagName).toBe('CODE');
    expect(screen.queryByText(/`src\/csv/)).toBeNull();
  });

  it('ends with what was found and not fixed in a completed run', () => {
    const run = INITIAL_RUNS.find((item) => item.id === 'run-111');
    if (!run) throw new Error('Missing run-111');
    render(
      <PrototypeStoreProvider>
        <RunReport run={run} />
      </PrototypeStoreProvider>,
    );
    expect(screen.getAllByRole('region').at(-1)).toHaveAccessibleName('Found but not fixed');
  });

  it('says that no review read the change when no review step fitted', () => {
    const run = INITIAL_RUNS.find((item) => item.id === 'run-116');
    if (!run) throw new Error('Missing run-116');
    render(
      <PrototypeStoreProvider>
        <RunReport run={run} />
      </PrototypeStoreProvider>,
    );
    expect(screen.getByRole('region', { name: 'Final report' })).toHaveTextContent('No review: no review step fitted this change.');
  });

  it('keeps quiet about the missing review in a blind test, where it would name the version', () => {
    const run = INITIAL_RUNS.find((item) => item.id === 'run-116');
    if (!run) throw new Error('Missing run-116');
    render(
      <PrototypeStoreProvider>
        <RunReport run={run} hideNoReview />
      </PrototypeStoreProvider>,
    );
    expect(screen.queryByText(/No review/)).not.toBeInTheDocument();
  });

  it('shows one whole version when Before or After above the swipe comparison is clicked', () => {
    const run = INITIAL_RUNS.find((item) => item.id === 'run-103');
    if (!run) throw new Error('Missing run-103');
    render(
      <PrototypeStoreProvider>
        <RunReport run={run} />
      </PrototypeStoreProvider>,
    );
    const slider = screen.getByLabelText('The error dialog names the row, computer, before and after');
    const names = within(within(screen.getByRole('group', { name: 'Computer' })).getByRole('group', { name: 'Show one version' }));
    const before = names.getByRole('button', { name: 'Before' });
    const after = names.getByRole('button', { name: 'After' });

    fireEvent.click(before);
    expect(slider).toHaveValue('100');
    expect(before).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(after);
    expect(slider).toHaveValue('0');
    expect(after).toHaveAttribute('aria-pressed', 'true');
    expect(before).toHaveAttribute('aria-pressed', 'false');
  });
});
