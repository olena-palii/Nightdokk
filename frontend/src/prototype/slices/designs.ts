import { useCallback, useMemo, useState } from 'react';
import { addIdea, type DesignBook, type NewIdea } from '@/domain/designs';
import { NOW, TODAY } from '@/domain/today';
import { INITIAL_DESIGNS, LAST_DESIGN_NUMBER } from '@/mocks/designs';
import type { DesignsStore } from '@/store/designs';

const AT = `${TODAY} ${NOW}`;
const INITIAL_BOOK: DesignBook = { designs: INITIAL_DESIGNS, lastNumber: LAST_DESIGN_NUMBER };

export function useMockDesigns() {
  const [book, setBook] = useState(INITIAL_BOOK);

  const createIdea = useCallback(
    (input: NewIdea): string => {
      const next = addIdea(book, input, AT);
      setBook(next);
      return `note-${String(next.lastNumber)}`;
    },
    [book],
  );

  const store = useMemo<DesignsStore>(() => ({ designs: book.designs, createIdea }), [book.designs, createIdea]);
  return { store };
}
