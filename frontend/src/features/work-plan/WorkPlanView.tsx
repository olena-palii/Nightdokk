import { useState, type ReactNode } from 'react';
import { dayHeading } from '@/domain/runDays';
import type { WorkPlan } from '@/domain/workPlan';
import { Part } from '@/features/page-part/Part';
import { PlanTable, type PlanTableRow } from '@/features/plan-table/PlanTable';
import { Button } from '@/ui';
import { usePlanRows } from './usePlanRows';

function PlanPart({ title, note, rows }: { title: string; note?: ReactNode; rows: readonly PlanTableRow[] }) {
  if (rows.length === 0) return null;
  return (
    <Part title={title} note={note}>
      <PlanTable label={`Tickets: ${title}`} rows={rows} />
    </Part>
  );
}

function DoneDays({ done }: Pick<WorkPlan, 'done'>) {
  const { rowOfDone } = usePlanRows();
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
            return <PlanPart key={day} title={`Done: ${name}, ${date}`} rows={items.map(rowOfDone)} />;
          })
        : null}
    </div>
  );
}

export function WorkPlanView({ plan, startNote }: { plan: WorkPlan; startNote?: ReactNode }) {
  const { rowOf } = usePlanRows();
  return (
    <>
      <DoneDays done={plan.done} />
      <PlanPart title="In progress" rows={plan.inProgress.map(rowOf)} />
      <PlanPart title="Can start" note={startNote} rows={plan.canStart.map(rowOf)} />
      {plan.next.map((tickets, index) => (
        <PlanPart key={index} title={`Next, step ${String(index + 1)}`} rows={tickets.map(rowOf)} />
      ))}
      <PlanPart
        title="Needs a decision"
        note={'These wait for a ticket closed as "Won\'t do". Remove the dependency, or close them too.'}
        rows={plan.stuck.map(rowOf)}
      />
    </>
  );
}
