import { useEffect } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useProjectsStore } from '@/store/projects';
import { HistoryPage } from './ProjectHistory';

function Nightdokk() {
  const { selectOnlyProject } = useProjectsStore();
  useEffect(() => selectOnlyProject('nightdokk'), [selectOnlyProject]);
  return <HistoryPage tab="history" onTabChange={() => {}} onOpenRun={() => {}} />;
}

function renderHistory() {
  render(
    <PrototypeStoreProvider>
      <Nightdokk />
    </PrototypeStoreProvider>,
  );
}

const rowOf = (title: string) => {
  const row = screen.getByRole('heading', { name: title }).closest('li');
  if (!row) throw new Error(`${title} is not a row`);
  return within(row);
};

const buttonOf = (title: string) => screen.getByRole('button', { name: `Rollback ${title}` });

function rollBack(title: string, reason: string) {
  fireEvent.click(buttonOf(title));
  const dialog = within(screen.getByRole('dialog', { name: 'What was wrong?' }));
  fireEvent.change(dialog.getByRole('textbox'), { target: { value: reason } });
  fireEvent.click(dialog.getByRole('button', { name: 'Rollback' }));
}

const topRow = () => {
  const today = within(screen.getByRole('region', { name: 'Sunday 13 December 2026' }));
  const [newest] = today.getAllByRole('heading', { level: 3 });
  return newest?.textContent;
};

describe('rollback in Project history', () => {
  it('offers it only for merged changes of the last update and newer ones', () => {
    renderHistory();
    expect(buttonOf('Show the queue on the page of a run')).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Rollback Centralize light/dark palette tokens' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rollback Highlight P0/P1 findings in decision rail' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rollback Use the on-primary token in the header badge' })).not.toBeInTheDocument();
  });

  it('turns the button off and says why when a change cannot be taken out', () => {
    renderHistory();
    expect(buttonOf('Keep the reason of a stopped run')).toBeDisabled();
    expect(buttonOf('Keep the reason of a stopped run')).toHaveAccessibleDescription('No rollback: it changed the database');
    expect(buttonOf('Retry a failed fetch once')).toHaveAccessibleDescription('No rollback: 2 later changes build on it');
  });

  it('adds a row on top with who did it and why, and takes the button from the change', () => {
    renderHistory();
    rollBack('Show the queue on the page of a run', '  The queue was empty  ');
    expect(topRow()).toBe('Rollback of “Show the queue on the page of a run”');
    expect(rowOf('Rollback of “Show the queue on the page of a run”').getByText('Rolled back by you: “The queue was empty”')).toBeVisible();
    expect(rowOf('Show the queue on the page of a run').getByText('Rolled back today at 23:59')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Rollback Show the queue on the page of a run' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('2 rollbacks wait for the next update.');
    expect(buttonOf('Rollback of “Show the queue on the page of a run”')).toHaveFocus();
    expect(screen.getByRole('link', { name: 'Open Update' })).toHaveAttribute('href', '#/settings/update');
  });

  it('takes the focus once, not again when the row is shown anew', () => {
    window.location.hash = '#/history';
    render(<PrototypeApp />);
    rollBack('Show the queue on the page of a run', '');
    const added = 'Rollback of “Show the queue on the page of a run”';
    expect(buttonOf(added)).toHaveFocus();
    const filter = within(screen.getByRole('group', { name: 'Project filter' }));
    fireEvent.click(filter.getByRole('button', { name: 'OrbitAudio' }));
    fireEvent.click(filter.getByRole('button', { name: 'Nightdokk' }));
    expect(buttonOf(added)).not.toHaveFocus();
  });

  it('brings a change back by rolling back its rollback, also without a reason', () => {
    renderHistory();
    rollBack('Rollback of “Sort sessions by last activity”', '');
    expect(topRow()).toBe('“Sort sessions by last activity” brought back');
    expect(rowOf('“Sort sessions by last activity” brought back').getByText('Rolled back by you')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Rollback Rollback of “Sort sessions by last activity”' })).not.toBeInTheDocument();
    rollBack('“Sort sessions by last activity” brought back', '');
    expect(topRow()).toBe('Rollback of “Sort sessions by last activity”');
  });

  it('merges nothing and says why when the tests fail', () => {
    renderHistory();
    rollBack('Open the last chat after a reload', 'It jumps');
    expect(buttonOf('Open the last chat after a reload')).toHaveAccessibleDescription(
      'Nothing was merged: the automatic tests failed in the chat window',
    );
    expect(screen.queryByRole('heading', { name: 'Rollback of “Open the last chat after a reload”' })).not.toBeInTheDocument();
  });

  it('changes nothing when you cancel', () => {
    renderHistory();
    fireEvent.click(buttonOf('Show the queue on the page of a run'));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(buttonOf('Show the queue on the page of a run')).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent('1 rollback waits for the next update.');
  });
});
