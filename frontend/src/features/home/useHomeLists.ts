import { managerOfDesign } from '@/domain/designStories';
import { waitsForYou } from '@/domain/designs';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';
import { useBoardsStore } from '@/store/boards';
import { useDesignsStore } from '@/store/designs';
import { useHomeStore } from '@/store/home';
import { useManagersStore } from '@/store/managers';
import { useRunsStore } from '@/store/runs';
import { homeLists, type HomeItem, type HomeLists } from './homeLists';

function useDesignsToApprove(projectId: string | null): HomeItem[] {
  const { designs } = useDesignsStore();
  const { managers } = useManagersStore();
  const { tickets } = useBoardsStore();
  return designs
    .filter((design) => design.projectId === projectId && waitsForYou(design))
    .map((design) => {
      const open = { kind: 'design', designId: design.id } as const;
      const manager = managerOfDesign(design, { managers, tickets }) ?? undefined;
      return {
        id: design.id,
        title: `Design: ${design.title}`,
        manager,
        note: manager ? undefined : 'Design',
        open,
        action: { label: 'Read', target: open },
      };
    });
}

export function useHomeLists(projectId: string | null): HomeLists {
  const toApprove = useDesignsToApprove(projectId);
  const { seenTicketIds } = useHomeStore();
  const { boards, tickets } = useBoardsStore();
  const { runs } = useRunsStore();
  const { managers } = useManagersStore();
  const book = useTicketBook();
  const lists = homeLists(projectId, { boards, tickets, runs, managers, book, seenTicketIds });
  return { ...lists, needsYou: [...toApprove, ...lists.needsYou] };
}
