import { useShownProofs } from '@/features/proof-card/useShownProofs';
import { criterionDone, type Manager, type ManagerState } from '@/domain/managers';
import { dayBefore, dayOf, TODAY } from '@/domain/today';
import { dayHeading } from '@/domain/runDays';
import type { StageBoxState } from '@/domain/stages';
import { usePlanOf, type Plan } from '@/features/manager-plan/usePlan';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { useShowsSeveralProjects } from '@/features/projects/useShowsSeveralProjects';
import { RowList, type RowColumn } from '@/features/row-list/RowList';
import { RowTitle } from '@/features/row-list/RowTitle';
import { StateIcon } from '@/features/row-parts/StateIcon';
import { Portrait } from '@/ui';

const STATES: Record<ManagerState, { label: string; icon: StageBoxState; rows: readonly StageBoxState[] }> = {
  needs_you: { label: 'Needs you', icon: 'needs_you', rows: ['needs_you', 'review_ready'] },
  failed: { label: 'Blocked', icon: 'failed', rows: ['failed'] },
  working: { label: 'Working', icon: 'working', rows: ['working'] },
  waiting: { label: 'Sleeping', icon: 'paused', rows: [] },
};

const STATE_ORDER = Object.keys(STATES);

const caption = 'text-style-caption whitespace-nowrap';

function wakesText({ regularWork }: Manager): string | undefined {
  if (regularWork.length === 0) return undefined;
  return `wakes up ${regularWork.map(({ when }) => when.charAt(0).toLowerCase() + when.slice(1)).join(' and ')}`;
}

function nowText(manager: Manager, { open, state }: Plan): string | undefined {
  const shown = STATES[state].rows.flatMap((wanted) => open.filter((item) => item.state === wanted));
  const [first] = shown;
  if (!first) return wakesText(manager);
  const more = shown.length > 1 ? ` and ${String(shown.length - 1)} more` : '';
  return `${first.ticket.key} ${first.ticket.title}${more}`;
}

function ManagerNow({ manager, plan }: { manager: Manager; plan: Plan }) {
  const text = nowText(manager, plan);
  return (
    <span title={text} className="block truncate text-style-caption">
      <span className="font-semibold text-heading">{STATES[plan.state].label}</span>
      {text ? ` · ${text}` : null}
    </span>
  );
}

function ManagerName({ manager, onSelect }: { manager: Manager; onSelect: (id: string) => void }) {
  return (
    <div className="run-row-name">
      <span className="run-row-emoji">
        <Portrait emoji={manager.emoji} small />
      </span>
      <RowTitle title={manager.name} onSelect={() => onSelect(manager.id)} />
    </div>
  );
}

function DoneCount({ manager: { criteria, proofs: kept } }: { manager: Manager }) {
  const proofs = useShownProofs(kept);
  if (criteria.length === 0) return null;
  const done = criteria.filter((criterion) => criterionDone(criterion, proofs)).length;
  return (
    <span className={caption}>
      {done} of {criteria.length} done
    </span>
  );
}

function LastChange({ manager }: { manager: Manager }) {
  const last = manager.log
    .map(({ day, time }) => ({ day, time }))
    .sort((a, b) => `${b.day}${b.time}`.localeCompare(`${a.day}${a.time}`))[0];
  if (!last) return null;
  return <span className={caption}>{last.day === dayBefore(0) ? last.time : dayHeading(last.day).date}</span>;
}

export interface ManagerListProps {
  managers: readonly Manager[];
  archived: boolean;
  selectedId: string | undefined;
  onSelect: (id: string) => void;
}

export function ManagerList({ managers, archived, selectedId, onSelect }: ManagerListProps) {
  const planOf = usePlanOf();
  const severalProjects = useShowsSeveralProjects();
  const columns: (RowColumn<Manager> | false)[] = [
    !archived && {
      id: 'state',
      label: 'State',
      width: 'w-12',
      cell: (manager) => {
        const { icon, label } = STATES[planOf(manager).state];
        return <StateIcon state={icon} label={label} />;
      },
    },
    { id: 'name', label: 'Manager', width: 'w-[25%]', cell: (manager) => <ManagerName manager={manager} onSelect={onSelect} /> },
    {
      id: 'status',
      label: archived ? 'Goal' : 'Status',
      cell: (manager) =>
        archived ? (
          <span title={manager.goal} className="block truncate text-style-caption">
            {manager.goal}
          </span>
        ) : (
          <ManagerNow manager={manager} plan={planOf(manager)} />
        ),
    },
    { id: 'stage', label: 'Progress', width: 'w-28', cell: (manager) => <DoneCount manager={manager} /> },
    severalProjects && {
      id: 'project',
      label: 'Project',
      width: 'w-32',
      cell: (manager) => (
        <span className="flex">
          {manager.projectId === null ? <span className={caption}>All projects</span> : <ProjectLabel projectId={manager.projectId} />}
        </span>
      ),
    },
    !archived && { id: 'time', label: 'Last change', width: 'w-28', align: 'right', cell: (manager) => <LastChange manager={manager} /> },
  ];
  const attention = (manager: Manager) => STATE_ORDER.indexOf(planOf(manager).state);
  return (
    <RowList
      rows={archived ? managers : [...managers].sort((a, b) => attention(a) - attention(b))}
      columns={columns.filter((column) => column !== false)}
      days={archived ? { dayOf: (manager) => dayOf(manager.archivedOn ?? ''), today: TODAY } : undefined}
      selectedId={selectedId}
      onSelect={onSelect}
    />
  );
}
