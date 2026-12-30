import { settingsOf, type Manager } from '@/domain/managers';
import { count } from '@/features/design-parts/labels';
import { usePlanOf } from '@/features/manager-plan/usePlan';
import { WorkPlanView } from '@/features/work-plan/WorkPlanView';
import { useManagersStore } from '@/store/managers';
import { EmptyState, Panel, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow, TableScroll } from '@/ui';
import { Part } from '@/features/page-part/Part';

function RegularWork({ items }: { items: Manager['regularWork'] }) {
  return (
    <Part title="Regular work">
      <Panel className="overflow-hidden">
        <TableScroll label="Regular work">
          <Table className="min-w-[20rem]">
            <TableHead>
              <TableHeaderCell>Work</TableHeaderCell>
              <TableHeaderCell>When</TableHeaderCell>
              <TableHeaderCell>Last done</TableHeaderCell>
            </TableHead>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.work}>
                  <TableCell>{item.work}</TableCell>
                  <TableCell>{item.when}</TableCell>
                  <TableCell>{item.lastDone}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableScroll>
      </Panel>
    </Part>
  );
}

export function PlanTab({ manager }: { manager: Manager }) {
  const { profiles } = useManagersStore();
  const { work, isEmpty } = usePlanOf()(manager);
  const { regularWork } = manager;
  const profile = profiles.find(({ name }) => name === manager.profile);
  const limit = profile ? settingsOf(manager, profile).maxRuns : 1;
  if (isEmpty && regularWork.length === 0) return <EmptyState>No plan yet.</EmptyState>;
  return (
    <div className="space-y-8">
      {regularWork.length > 0 ? <RegularWork items={regularWork} /> : null}
      <WorkPlanView
        plan={work}
        startNote={`The manager starts these from the top, up to ${count(limit, 'run')} at once. It skips the ones cancelled by you.`}
      />
    </div>
  );
}
