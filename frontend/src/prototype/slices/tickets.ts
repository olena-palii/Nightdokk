import { useMemo } from 'react';
import { patchById } from '@/domain/lists';
import type { BoardTask, Story } from '@/domain/types';
import type { Setter } from './setter';

export function useTickets(setStories: Setter<Story[]>, setTasks: Setter<BoardTask[]>) {
  return useMemo(
    () => ({
      renameTicket: (id: string, title: string) => {
        const trimmed = title.trim();
        if (!trimmed) return;
        setStories((previous) => patchById(previous, id, { title: trimmed }));
        setTasks((previous) => patchById(previous, id, { title: trimmed }));
      },
    }),
    [setStories, setTasks],
  );
}
