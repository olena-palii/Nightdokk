import { managerOfDesign } from '@/domain/designStories';
import { waitsForYou } from '@/domain/designs';
import type { Manager } from '@/domain/managers';
import { askedIn } from '@/features/design-questions/askers';
import { useDesignFinished } from '@/features/design-parts/useDesignState';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';
import { useBoardsStore } from '@/store/boards';
import { useDesignsStore } from '@/store/designs';
import { useHomeStore } from '@/store/home';
import { useManagersStore } from '@/store/managers';
import { useRunsStore } from '@/store/runs';
import { homeLists, type HomeLists, type NeedsYouItem } from '@/features/home-lists/homeLists';

export function useHomeLists(lead: Manager): HomeLists {
  const { designs } = useDesignsStore();
  const { seenDone } = useHomeStore();
  const { boards, tickets } = useBoardsStore();
  const { runs } = useRunsStore();
  const { managers, leads } = useManagersStore();
  const book = useTicketBook();
  const finished = useDesignFinished();
  const toRead: NeedsYouItem[] = designs
    .filter((design) => design.projectId === lead.projectId && waitsForYou(design, finished(design)))
    .map((design) => ({
      id: design.id,
      kind: 'design',
      title: design.title,
      manager: managerOfDesign(design, { managers, tickets }) ?? lead,
      target: { kind: 'design', designId: design.id },
      asked: askedIn(design, finished(design), [...managers, ...leads]),
    }));
  const lists = homeLists({ boards, tickets, runs, managers, lead, book, seenDone });
  return { ...lists, needsYou: [...toRead, ...lists.needsYou] };
}
