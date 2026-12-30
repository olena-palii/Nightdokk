import type { Design } from '@/domain/designs';
import { designOfTicket } from '@/domain/designPlaces';
import type { PlannedTask } from '@/domain/planWaves';
import { runIdsOf } from '@/domain/tasks';
import { formatRoute } from '@/domain/route';
import type { Ticket } from '@/domain/types';
import { useBoardsStore } from '@/store/boards';
import { useDesignsStore } from '@/store/designs';
import { cx, focusRing } from '@/ui';

type Place = PlannedTask['source'];

export function DesignLink({ design, place }: { design: Pick<Design, 'id' | 'title'>; place?: Place }) {
  return (
    <a
      href={formatRoute({ page: 'designs', designId: design.id, place })}
      title={design.title}
      className={cx('shrink-0 text-style-caption whitespace-nowrap text-accent-text! hover:underline', focusRing)}>
      {design.id}
    </a>
  );
}

interface DesignOfProps {
  runId?: string;
  taskIds?: readonly string[];
}

export function DesignOf({ runId, taskIds = [] }: DesignOfProps) {
  const { designs } = useDesignsStore();
  const { tickets } = useBoardsStore();
  const ofTickets = tickets
    .filter((task) => taskIds.includes(task.id) || (runId !== undefined && runIdsOf(task).includes(runId)))
    .map((ticket) => designOfTicket(ticket, { designs, tickets }));
  const found = designs.filter(
    (design) =>
      ofTickets.includes(design) || (runId !== undefined && design.waves.some(({ tasks }) => tasks.some((item) => item.runId === runId))),
  );
  if (found.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 text-style-caption">
      {found.length === 1 ? 'Design' : 'Designs'}
      {found.map((design) => (
        <DesignLink key={design.id} design={design} />
      ))}
    </span>
  );
}

export interface TaskDesign {
  design: Design;
  place: Place;
}

export function useDesignsOfTask(): (ticket: Ticket) => TaskDesign[] {
  const { designs } = useDesignsStore();
  const { tickets } = useBoardsStore();
  return (ticket) => {
    const design = designOfTicket(ticket, { designs, tickets });
    const planned = design?.waves.flatMap(({ tasks }) => tasks).find((item) => item.ticket === ticket.key);
    return design ? [{ design, place: planned?.source }] : [];
  };
}
