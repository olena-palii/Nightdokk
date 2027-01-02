import type { Design } from '@/domain/designs';
import { ticketsOfDesign } from '@/domain/designStories';
import { workPlan } from '@/domain/workPlan';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';
import { WorkPlanView } from '@/features/work-plan/WorkPlanView';
import { useBoardsStore } from '@/store/boards';
import { useDesignsStore } from '@/store/designs';
import { EmptyState } from '@/ui';
import { CoveragePanel } from './CoveragePanel';

export function PlanTab({ design }: { design: Design }) {
  const { tickets } = useBoardsStore();
  const { designs } = useDesignsStore();
  const book = useTicketBook();
  const work = ticketsOfDesign(design, { designs, tickets });
  return (
    <div className="space-y-8">
      {work.every(({ id }) => id === design.storyId) ? <EmptyState>No plan yet.</EmptyState> : <WorkPlanView plan={workPlan(work, book)} />}
      <CoveragePanel design={design} />
    </div>
  );
}
