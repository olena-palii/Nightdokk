import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_MANAGERS } from '@/mocks/managers';
import { INITIAL_BOARDS } from '@/mocks/mockData';
import { isLastActive, leadRefusal, managerOfBoard } from './managerBoards';
import type { Manager } from './managers';
import type { Board } from './types';

const [seedManager] = INITIAL_MANAGERS as [Manager, ...Manager[]];
const [seedBoard] = INITIAL_BOARDS as [Board, ...Board[]];
const board = (id: string, archived: boolean): Board => ({ ...seedBoard, id, key: id, archived });
const manager = (id: string, boardId: string | null, archivedOn?: string): Manager => ({
  ...seedManager,
  id,
  name: id,
  boardId,
  archivedOn,
});

it('gives each active board to the first manager that asks for it, and an archived one to nobody', () => {
  const request = fc.record({ boardId: fc.constantFrom('B1', 'B2', 'B3', 'B4'), archived: fc.boolean() });
  fc.assert(
    fc.property(fc.array(request, { maxLength: 12 }), (requests) => {
      let managers: readonly Manager[] = [manager('Without a board', null)];
      const first = new Map<string, string>();
      requests.forEach(({ boardId, archived }, index) => {
        const name = `Manager ${String(index)}`;
        const refusal = leadRefusal(managers, board(boardId, archived));
        const leader = first.get(boardId);
        if (archived) expect(refusal).toBe(`${boardId} is in the archive.`);
        else if (leader) expect(refusal).toBe(`${boardId} already has the manager ${leader}.`);
        else {
          expect(refusal).toBeNull();
          first.set(boardId, name);
          managers = [...managers, manager(name, boardId)];
        }
        for (const id of ['B1', 'B2', 'B3', 'B4']) expect(managerOfBoard(managers, id)?.name).toBe(first.get(id));
      });
      expect(managerOfBoard(managers, undefined)).toBeNull();
    }),
  );
});

it('finds the last active manager only when all others are archived', () => {
  fc.assert(
    fc.property(fc.array(fc.boolean(), { minLength: 1, maxLength: 5 }), (archived) => {
      const managers = archived.map((isArchived, index) => manager(String(index), null, isArchived ? '2026-12-01 09:00' : undefined));
      const active = archived.flatMap((isArchived, index) => (isArchived ? [] : [String(index)]));
      const last = managers.filter((item) => isLastActive(managers, item)).map(({ id }) => id);
      expect(last).toEqual(active.length === 1 ? active : []);
    }),
  );
});
