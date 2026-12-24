import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { INITIAL_EXPERIMENTS } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import { ExperimentManagerBot } from './ExperimentManagerBot';

describe('ExperimentManagerBot', () =>
  it('adapts the single Summarize button to list vs report context and creates/edits experiments', () => {
    const { rerender } = render(
      <PrototypeStoreProvider>
        <ExperimentManagerBot />
      </PrototypeStoreProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open Nova · Experiment Manager' }));
    expect(screen.getByRole('dialog', { name: 'Nova · Experiment Manager' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Summarize report' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));
    expect(screen.getByText(/6 experiments active\./)).toBeInTheDocument();

    rerender(
      <PrototypeStoreProvider>
        <ExperimentManagerBot reportExperiment={INITIAL_EXPERIMENTS[0]} />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));
    expect(screen.getByText(/Report "Strict ESLint \+ palette token lint before reviewer handoff":/)).toBeInTheDocument();

    const input = screen.getByLabelText('Ask Nova · Experiment Manager');
    fireEvent.change(input, {
      target: { value: 'create experiment: Guard SQLite WAL | tags: sqlite-lock' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByText(/Created experiment "Guard SQLite WAL"/)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'edit experiment: Guard SQLite WAL v2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByText(/Renamed "Guard SQLite WAL" to "Guard SQLite WAL v2"/)).toBeInTheDocument();
  }));
