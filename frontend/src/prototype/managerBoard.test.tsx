import { act, cleanup, render } from '@testing-library/react';
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { isLastActive, managerOfBoard } from '@/domain/managerBoards';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useBoardsStore } from '@/store/boards';
import { useManagersStore } from '@/store/managers';

const useStores = () => ({ ...useManagersStore(), ...useBoardsStore() });
type Stores = ReturnType<typeof useStores>;

function renderStores(): () => Stores {
  const current: { stores?: Stores } = {};
  function Probe() {
    current.stores = useStores();
    return null;
  }
  render(<Probe />, { wrapper: PrototypeStoreProvider });
  return () => current.stores as Stores;
}

const pick = <T,>(items: readonly T[], index: number): T => items[index % items.length] as T;

const actions: Record<string, (stores: Stores, choice: number) => void> = {
  addManager: ({ addManager, boards, managers }, choice) => {
    const board = pick(boards, choice);
    const add = () => addManager({ name: `Manager ${String(managers.length)}`, goal: '', projectId: board.projectId, boardId: board.id });
    if (board.archived || board.small || managers.some(({ boardId }) => boardId === board.id)) expect(add).toThrow(board.key);
    else add();
  },
  archiveManager: ({ archiveManager, managers }, choice) => {
    const manager = pick(managers, choice);
    if (!isLastActive(managers, manager)) archiveManager(manager.id);
  },
  restoreManager: ({ restoreManager, managers }, choice) => restoreManager(pick(managers, choice).id),
  archiveBoard: ({ archiveBoard, boards, managers }, choice) => {
    const board = pick(boards, choice);
    const manager = managerOfBoard(managers, board.id);
    if (!manager || !isLastActive(managers, manager)) archiveBoard(board.id);
  },
  unarchiveBoard: ({ unarchiveBoard, boards }, choice) => unarchiveBoard(pick(boards, choice).id),
};

it('gives a board one manager at most, and keeps the two active or archived together', () => {
  fc.assert(
    fc.property(
      fc.array(fc.record({ name: fc.constantFrom(...Object.keys(actions)), choice: fc.nat(60) }), { minLength: 1, maxLength: 12 }),
      (steps) => {
        const stores = renderStores();
        const statuses = () => stores().tickets.map(({ id, work }) => [id, work]);
        const before = statuses();
        for (const { name, choice } of steps) {
          act(() => actions[name]?.(stores(), choice));
          const { boards, managers } = stores();
          const led = managers.flatMap(({ boardId }) => boardId ?? []);
          expect(led.length).toBeGreaterThanOrEqual(4);
          expect(new Set(led).size).toBe(led.length);
          for (const { boardId, archivedOn } of managers) {
            if (boardId === null) continue;
            expect(boards.find(({ id }) => id === boardId)?.archived ?? false).toBe(archivedOn !== undefined);
          }
        }
        expect(statuses()).toEqual(before);
        cleanup();
      },
    ),
    { numRuns: 60 },
  );
});
