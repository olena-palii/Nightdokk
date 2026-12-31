import { useCallback, useMemo, useState } from 'react';
import {
  acceptProof,
  addIdea,
  approveDesign,
  moveDesign,
  withdrawIdea,
  writeDesign,
  type Design,
  type DesignBook,
  type DesignPlace,
  type NewIdea,
} from '@/domain/designs';
import { placeRefusal } from '@/domain/designPlaces';
import { findByKey } from '@/domain/keys';
import { updateById } from '@/domain/lists';
import { withManager } from '@/domain/managerDesigns';
import { NOW, TODAY } from '@/domain/today';
import { INITIAL_DESIGNS, LAST_DESIGN_NUMBER } from '@/mocks/designs';
import type { BoardsStore } from '@/store/boards';
import { momentNow } from '@/prototype/clock';
import type { DesignsStore } from '@/store/designs';

const AT = `${TODAY} ${NOW}`;
const INITIAL_BOOK: DesignBook = { designs: INITIAL_DESIGNS, lastNumber: LAST_DESIGN_NUMBER };

export function useMockDesigns({ boards, tickets }: Pick<BoardsStore, 'boards' | 'tickets'>) {
  const [book, setBook] = useState(INITIAL_BOOK);

  const change = useCallback(
    (id: string, next: (design: Design) => Design) =>
      setBook((previous) => ({ ...previous, designs: updateById(previous.designs, id, next) })),
    [],
  );

  const createIdea = useCallback(
    (input: NewIdea): string => {
      const next = addIdea(book, input, AT);
      setBook(next);
      return `design-${String(next.lastNumber)}`;
    },
    [book],
  );

  const removeIdea = useCallback((id: string) => setBook((previous) => withdrawIdea(previous, id)), []);

  const changeDesigns = useCallback(
    (next: (designs: readonly Design[]) => Design[]) => setBook((previous) => ({ ...previous, designs: next(previous.designs) })),
    [],
  );

  const placeDesign = useCallback(
    (id: string, key: string): string | null => {
      const design = book.designs.find((item) => item.id === id);
      if (!design) throw new Error(`Unknown design ${id}`);
      const [board, ticket] = [findByKey(boards, key), findByKey(tickets, key)];
      const item = board ?? ticket;
      if (!item) return `No board or ticket has the key ${key.trim().toUpperCase()}.`;
      const place: DesignPlace = { kind: board ? 'board' : 'ticket', id: item.id };
      const refusal = placeRefusal(design, place, { designs: book.designs, boards, tickets });
      if (refusal === null) change(id, (current) => ({ ...current, place }));
      return refusal;
    },
    [boards, book.designs, change, tickets],
  );

  const actions = useMemo<Omit<DesignsStore, 'designs' | 'createIdea' | 'placeDesign'>>(
    () => ({
      write: (id, version) => change(id, (design) => writeDesign(design, { ...version, at: AT })),
      approveVersion: (id, version) => change(id, (design) => approveDesign(design, version, AT)),
      changeManager: (id, manager) => {
        const at = momentNow();
        change(id, (design) => withManager(design, manager, at));
      },
      acceptProof: (id, proofId) => change(id, (design) => acceptProof(design, proofId)),
      moveTo: (id, status, text = '') => change(id, (design) => moveDesign(design, status, text, AT)),
    }),
    [change],
  );

  const store = useMemo<DesignsStore>(
    () => ({ designs: book.designs, createIdea, placeDesign, ...actions }),
    [book.designs, createIdea, placeDesign, actions],
  );
  return { store, removeIdea, changeDesigns };
}
