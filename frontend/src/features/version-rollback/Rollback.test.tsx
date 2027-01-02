import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeApp } from '@/prototype/PrototypeShell';
import { PrototypeStoreProvider } from '@/prototype/store';
import { mockRollback, ROLLBACK_EXAMPLES } from '@/mocks/versionRollback';
import { BeforeUpdate } from './RollbackNotes';
import { RollbackPanel } from './RollbackPanel';
import { SettingsView } from '@/features/settings/SettingsView';

const CHANGES = [{ commit: 'a', short_commit: 'a', title: 'feat: check at once (#90)' }];

const panel = (title: string) => within(screen.getByRole('heading', { name: title }).closest('section') ?? document.body);

const warningOf = (title: string) => {
  const found = ROLLBACK_EXAMPLES.find((example) => example.title === title);
  if (!found) throw new Error(`No example ${title}`);
  return found.warning;
};

function renderBlock(title: string) {
  const warning = warningOf(title);
  render(
    <>
      <RollbackPanel offer={mockRollback(warning, CHANGES)} rolledBack={false} busy={false} onRollBack={() => {}} />
      <BeforeUpdate next={warning} />
    </>,
  );
}

describe('the block Rollback', () => {
  it('lists what goes away, without a warning when the database stayed as it was', () => {
    renderBlock('The update left the database as it was');
    expect(screen.getByRole('heading', { name: 'This change goes away' })).toBeVisible();
    expect(screen.getByText('Check at once (#90)')).toBeVisible();
    expect(screen.getByText('The interface and the server change back. Agents that work go on.')).toBeVisible();
    expect(screen.queryByText(/database|At the computer|cannot be taken back/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rollback and reload' })).toBeEnabled();
    expect(screen.getByRole('link', { name: /Open Project history$/ })).toHaveAttribute('href', '#/history');
  });

  it('says what is hidden after something was added to the database, and not before the update', () => {
    renderBlock('The update added something to the database');
    expect(screen.getByText(/The names of connected devices are hidden until you update again\.$/)).toBeVisible();
    expect(screen.queryByText(/A rollback of this update/)).not.toBeInTheDocument();
  });

  it('names the step at the computer, also before the update', () => {
    renderBlock('Going back needs a step at the computer');
    expect(screen.getByText(/^At the computer: After the rollback, stop Nightdokk/)).toBeVisible();
    expect(screen.getByText(/^A rollback of this update needs a step at the computer:/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Rollback and reload' })).toBeEnabled();
  });

  it('turns the button off with the reason when the update cannot be taken back', () => {
    renderBlock('The update cannot be taken back');
    expect(screen.getByRole('button', { name: 'Rollback and reload' })).toBeDisabled();
    expect(screen.getAllByText(/^This update cannot be taken back: it moved your saved sign-ins/)).toHaveLength(2);
  });

  it('goes back once, and Update then says that the next update brings the bad change back', () => {
    render(
      <PrototypeStoreProvider>
        <SettingsView section="update" onSection={() => {}} />
      </PrototypeStoreProvider>,
    );
    expect(screen.queryByText(/You rolled back the last update/)).not.toBeInTheDocument();
    expect(screen.getByText('3 commits behind main')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Rollback and reload' }));
    expect(screen.queryByRole('button', { name: 'Rollback and reload' })).not.toBeInTheDocument();
    expect(panel('Rollback').getByText('You can go back one version, not further.')).toBeVisible();
    expect(screen.getByText('9 commits behind main')).toBeVisible();
    expect(screen.getByText(/You rolled back the last update/)).toBeVisible();
    expect(screen.getByText(/^A rollback of this update needs a step at the computer:/)).toBeVisible();
    expect(screen.getByText('4b1f0a7')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Update and reload' }));
    expect(screen.getByText('Updated 5 days ago')).toBeVisible();
    expect(screen.queryByText('These 6 commits were installed.')).not.toBeInTheDocument();
  });

  it('keeps the notice until the bad change is taken out', () => {
    window.history.replaceState(null, '', '#/settings/update');
    render(<PrototypeApp />);
    const go = (hash: string) =>
      act(() => {
        window.location.hash = hash;
        fireEvent(window, new HashChangeEvent('hashchange'));
      });
    fireEvent.click(screen.getByRole('button', { name: 'Rollback and reload' }));
    expect(screen.getByText(/You rolled back the last update/)).toBeInTheDocument();

    go('#/history');
    fireEvent.click(screen.getByRole('button', { name: 'Rollback Show the queue on the page of a run' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'What was wrong?' })).getByRole('button', { name: 'Rollback' }));
    go('#/settings/update');

    expect(screen.queryByText(/You rolled back the last update/)).not.toBeInTheDocument();
  });
});
