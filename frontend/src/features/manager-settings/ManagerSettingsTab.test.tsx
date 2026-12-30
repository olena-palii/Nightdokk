import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { BoardEmoji } from '@/features/board-manager/BoardEmoji';
import { PastManagers } from '@/features/board-manager/PastManagers';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useBoardsStore } from '@/store/boards';
import { useManagersStore } from '@/store/managers';
import { ManagerSettingsTab } from './ManagerSettingsTab';

const useStores = () => ({ ...useManagersStore(), ...useBoardsStore() });

function renderSettings() {
  const current: { stores?: ReturnType<typeof useStores> } = {};
  function Probe() {
    const stores = useStores();
    current.stores = stores;
    const manager = stores.managers.find(({ id }) => id === 'run-reliability');
    return (
      <>
        {manager ? <ManagerSettingsTab manager={manager} /> : null}
        <BoardEmoji boardId="brd-4" />
        <PastManagers boardId="brd-4" />
      </>
    );
  }
  render(<Probe />, { wrapper: PrototypeStoreProvider });
  return () => current.stores as ReturnType<typeof useStores>;
}

it('leaves a board to the manager that took it, also when the one before comes back', () => {
  const stores = renderSettings();
  const isArchived = (id: string) => stores().boards.find((board) => board.id === id)?.archived ?? false;
  const nameOf = (id: string) => screen.queryByTitle(`Manager: ${id}`);
  let second = '';
  act(() => {
    second = stores().addManager({ name: 'Second', goal: '', projectId: 'nightdokk', boardIds: [] });
  });
  act(() => stores().archiveManager('run-reliability'));
  act(() => stores().archiveBoard('brd-1'));
  act(() => void stores().leadBoard(second, 'ND-31'));
  act(() => stores().archiveManager(second));
  act(() => stores().archiveBoard('brd-4'));
  expect(nameOf('Second')).toBeVisible();
  expect(nameOf('Run reliability')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Restore the manager' }));
  expect([isArchived('brd-1'), isArchived('brd-4')]).toEqual([false, true]);
  const past = within(screen.getByRole('list', { name: 'Managers before' })).getAllByRole('listitem');
  expect(past.map(({ textContent }) => textContent)).toEqual([
    'Second 13 Dec',
    'Run reliability 5 Dec – 13 Dec',
    'Inbox images 12 Nov – 20 Nov',
  ]);
});
