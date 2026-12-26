import { chooseValue } from '@/test/select';
import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { BlindTestsView } from './BlindTestsView';

type View = 'list' | 'new' | { testId: string };

function BlindTestsHarness({ initialView = 'list' }: { initialView?: View }) {
  const [view, setView] = useState<View>(initialView);
  return (
    <PrototypeStoreProvider>
      <BlindTestsView
        view={view}
        backLabel="Blind test"
        onBack={() => setView('list')}
        onNewTest={() => setView('new')}
        onOpenTest={(testId) => setView({ testId })}
        onOpenStages={() => setView('list')}
      />
    </PrototypeStoreProvider>
  );
}

describe('BlindTestsView', () => {
  it('judges all 3 rounds blindly, then reveals the winner with how sure the result is', () => {
    render(<BlindTestsHarness />);

    expect(screen.getByRole('heading', { name: 'Blind test' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'CSV parser error recovery comparison' }));

    expect(screen.getByText(/The letters are shuffled every round/)).toBeVisible();
    expect(screen.queryByRole('tab', { name: 'Result' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Pick Option B' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next: round 2' }));

    fireEvent.click(screen.getByRole('button', { name: 'Pick Option C' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next: round 3' }));

    fireEvent.click(screen.getByRole('button', { name: 'Pick Option A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Finish and see the result' }));

    expect(screen.getByText('Completed')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'One version won 3 of 3 rounds' })).toBeVisible();
    expect(screen.queryByText('Opus 5.6 · High effort')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reveal the versions' }));
    expect(screen.getByRole('heading', { name: 'Opus 5.6 · High effort' })).toBeVisible();
    expect(screen.getByText('Likely better')).toBeVisible();

    const rounds = within(screen.getByRole('tablist', { name: 'Blind test rounds' }));
    fireEvent.click(rounds.getByRole('tab', { name: /Round 1/ }));
    expect(screen.getAllByText('Opus 5.6').length).toBeGreaterThan(0);
  });

  it('keeps versions independent when replacing a middle version', () => {
    render(<BlindTestsHarness initialView="new" />);
    const add = screen.getByRole('button', { name: 'Add version' });
    fireEvent.click(add);
    fireEvent.click(screen.getByRole('button', { name: 'Add agent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove version 2' }));
    fireEvent.click(add);
    fireEvent.click(screen.getByRole('button', { name: 'Add agent' }));
    chooseValue(screen.getByLabelText('Version 3 provider'), 'codex');
    expect(screen.getByLabelText('Version 2 provider')).toHaveAttribute('data-value', 'claude');
    expect(screen.getByLabelText('Version 3 provider')).toHaveAttribute('data-value', 'codex');
    const skills = within(screen.getByRole('group', { name: 'Skills for Version 1' }));
    expect(skills.getByRole('button', { name: 'test-suite', pressed: true })).toBeVisible();
  });

  it('creates a new blind test on a dedicated page with custom per-round tasks and up to 4 versions', () => {
    render(<BlindTestsHarness />);

    fireEvent.click(screen.getByRole('button', { name: /New blind test/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'New blind test' })).toBeVisible();

    fireEvent.change(screen.getByLabelText('Test title'), { target: { value: 'SQLite lock audit' } });
    fireEvent.click(screen.getByRole('button', { name: 'Custom task per round' }));
    fireEvent.change(screen.getByLabelText('Round 1 task'), { target: { value: 'Test busy_timeout under contention' } });
    fireEvent.change(screen.getByLabelText('Round 2 task'), { target: { value: 'Test WAL checkpoint recovery' } });
    fireEvent.change(screen.getByLabelText('Round 3 task'), { target: { value: 'Test online backup lock' } });

    const addBtn = screen.getByRole('button', { name: /Add version/ });
    fireEvent.click(addBtn);
    fireEvent.click(screen.getByRole('button', { name: 'Add agent' }));
    fireEvent.click(addBtn);
    fireEvent.click(screen.getByRole('button', { name: 'Add agent' }));
    expect(addBtn).toBeDisabled();
    expect(screen.getByText('Versions to compare (4/4)')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Start blind test' }));
    expect(screen.getByRole('heading', { name: 'SQLite lock audit' })).toBeVisible();
    expect(screen.getByText(/Waiting for all rounds to finish/)).toBeVisible();
    expect(screen.getByText('Each round has its own task.')).toBeVisible();
    expect(screen.queryByText(/custom round tasks/)).not.toBeInTheDocument();

    expect(screen.getByRole('meter', { name: 'Rounds complete' })).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByText('Round 3')).toBeVisible();
    expect(screen.queryByText(/Test online backup lock/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Complete all rounds' }));
    expect(screen.getByText('Round 1 — Test busy_timeout under contention')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Pick Option A' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Pick Option D' })).toBeVisible();
    expect(screen.getAllByRole('article', { name: 'Agent report' })).toHaveLength(4);
    fireEvent.click(screen.getByRole('tab', { name: 'Round 3' }));
    expect(screen.getByText('Round 3 — Test online backup lock')).toBeVisible();
  });
});
