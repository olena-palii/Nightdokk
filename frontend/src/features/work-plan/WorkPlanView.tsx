import type { ReactNode } from 'react';
import type { WorkPlan } from '@/domain/workPlan';
import { Part } from '@/features/page-part/Part';
import { PlanTable, type PlanTableRow } from '@/features/plan-table/PlanTable';
import { usePlanRows } from './usePlanRows';

function PlanPart({ title, note, rows }: { title: string; note?: ReactNode; rows: readonly PlanTableRow[] }) {
  if (rows.length === 0) return null;
  return (
    <Part title={title} note={note}>
      <PlanTable label={`Tickets: ${title}`} rows={rows} />
    </Part>
  );
}

export function WorkPlanView({ plan, startNote }: { plan: WorkPlan; startNote?: ReactNode }) {
  const { rowOf, rowOfDone } = usePlanRows();
  return (
    <>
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
      <PlanPart title="Done" rows={plan.done.map(rowOfDone)} />
    </>
  );
}
