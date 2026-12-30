import type { Design } from '@/domain/designs';
import { ticketsOfDesign } from '@/domain/designPlaces';
import { workPlan } from '@/domain/workPlan';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';
import { WorkPlanView } from '@/features/work-plan/WorkPlanView';
import { useBoardsStore } from '@/store/boards';
import { useDesignsStore } from '@/store/designs';
import { Panel } from '@/ui';

export function PlanPanel({ design }: { design: Design }) {
  const { tickets } = useBoardsStore();
  const { designs } = useDesignsStore();
  const book = useTicketBook();
  const work = ticketsOfDesign(design, { designs, tickets });
  if (work.length === 0) return null;
  return (
    <Panel padding="md" className="space-y-8">
      <WorkPlanView plan={workPlan(work, book)} />
    </Panel>
  );
}
