import { useState, type ReactNode } from 'react';
import { dayHeading } from '@/domain/runDays';
import type { Ticket } from '@/domain/types';
import type { WorkPlan } from '@/domain/workPlan';
import { Part } from '@/features/page-part/Part';
import { PlanTable } from '@/features/plan-table/PlanTable';
import { Button } from '@/ui';
import { usePlanRow } from './usePlanRow';

function PlanPart({ title, note, tickets }: { title: string; note?: ReactNode; tickets: readonly Ticket[] }) {
  const rowOf = usePlanRow();
  if (tickets.length === 0) return null;
  return (
    <Part title={title} note={note}>
      <PlanTable label={`Tickets: ${title}`} rows={tickets.map(rowOf)} />
    </Part>
  );
}

function DoneDays({ done }: Pick<WorkPlan, 'done'>) {
  const [shown, setShown] = useState(false);
  const count = done.reduce((sum, { items }) => sum + items.length, 0);
  if (count === 0) return null;
  return (
    <div className="space-y-6">
      <Button size="sm" variant="ghost" aria-expanded={shown} onClick={() => setShown(!shown)}>
        {shown ? 'Hide' : 'Show'} {count} done
      </Button>
      {shown
        ? done.map(({ day, items }) => {
            const { name, date } = dayHeading(day);
            return <PlanPart key={day} title={`Done: ${name}, ${date}`} tickets={items} />;
          })
        : null}
    </div>
  );
}

export function WorkPlanView({ plan, startNote }: { plan: WorkPlan; startNote?: ReactNode }) {
  return (
    <>
      <DoneDays done={plan.done} />
      <PlanPart title="In progress" tickets={plan.inProgress} />
      <PlanPart title="Can start" note={startNote} tickets={plan.canStart} />
      {plan.next.map((tickets, index) => (
        <PlanPart key={index} title={`Next, step ${String(index + 1)}`} tickets={tickets} />
      ))}
      <PlanPart
        title="Needs a decision"
        note={'These wait for a ticket closed as "Won\'t do". Remove the dependency, or close them too.'}
        tickets={plan.stuck}
      />
    </>
  );
}
