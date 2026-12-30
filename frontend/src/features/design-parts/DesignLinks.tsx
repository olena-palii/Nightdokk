import type { Design } from '@/domain/designs';
import type { PlannedTask } from '@/domain/planWaves';
import { runIdsOf } from '@/domain/tasks';
import { formatRoute } from '@/domain/route';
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
  const { tasks } = useBoardsStore();
  const tickets = tasks
    .filter((task) => taskIds.includes(task.id) || (runId !== undefined && runIdsOf(task).includes(runId)))
    .map(({ key }) => key);
  const found = designs.filter(({ waves }) =>
    waves.some((wave) => wave.tasks.some((item) => tickets.includes(item.ticket) || (runId !== undefined && item.runId === runId))),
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

export function useDesignsOfTask(): (ticket: string) => TaskDesign[] {
  const { designs } = useDesignsStore();
  return (ticket) =>
    designs.flatMap((design) => {
      const planned = design.waves.flatMap(({ tasks }) => tasks).find((item) => item.ticket === ticket);
      return planned ? [{ design, place: planned.source }] : [];
    });
}
