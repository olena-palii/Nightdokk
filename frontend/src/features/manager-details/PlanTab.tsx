import { useLayoutEffect, useRef } from 'react';
import type { Manager } from '@/domain/managers';
import type { PlanWave } from '@/domain/planWaves';
import { usePlanOf } from '@/features/manager-plan/usePlan';
import { PlanTable } from '@/features/plan-table/PlanTable';
import { RecordText } from '@/features/record-text/RecordText';
import { EmptyState, Panel, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow, TableScroll } from '@/ui';
import { Part } from '@/features/page-part/Part';

function waveNote(wave: PlanWave): string {
  if (!wave.from) return `Waits for ${wave.waitsFor ?? 'the wave before it'}`;
  return wave.to ? `${wave.from} – ${wave.to}` : wave.from;
}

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
  const { waves, current } = usePlanOf()(manager);
  const inWork = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    inWork.current?.scrollIntoView({ block: 'start' });
  }, []);
  const { regularWork } = manager;
  if (waves.length + regularWork.length === 0) return <EmptyState>No plan yet.</EmptyState>;
  return (
    <div className="space-y-8">
      {regularWork.length > 0 ? <RegularWork items={regularWork} /> : null}
      {waves.map((wave) => (
        <Part
          key={wave.number}
          ref={wave === current && wave.number > 1 ? inWork : undefined}
          title={`Wave ${String(wave.number)}`}
          note={<RecordText manager={manager}>{waveNote(wave)}</RecordText>}>
          <PlanTable label="Tasks of the wave" rows={wave.rows} />
        </Part>
      ))}
    </div>
  );
}
