import { useMemo } from 'react';
import type { Design } from '@/domain/designs';
import { planWaves, type PlanWave } from '@/domain/planWaves';
import { LinkedText } from '@/features/linked-text/LinkedText';
import { Part } from '@/features/page-part/Part';
import { PlanTable } from '@/features/plan-table/PlanTable';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';
import { Panel } from '@/ui';

function waveNote({ from, to, waitsFor }: PlanWave): string {
  if (!from) return waitsFor ? `Waits for ${waitsFor}` : 'Not started';
  return to ? `${from} – ${to}` : from;
}

export function PlanPanel({ design }: { design: Design }) {
  const { tickets } = useBoardsStore();
  const { runs } = useRunsStore();
  const waves = useMemo(() => planWaves(design.waves, tickets, new Map(runs.map((run) => [run.id, run]))), [design.waves, tickets, runs]);
  if (waves.length === 0) return null;
  return (
    <Panel padding="md" className="space-y-8">
      {waves.map((wave) => (
        <Part key={wave.number} title={`Wave ${String(wave.number)}`} note={<LinkedText>{waveNote(wave)}</LinkedText>}>
          <PlanTable
            label={`Tasks of wave ${String(wave.number)}`}
            rows={wave.rows.map(({ task, run, ...row }) => ({ ...row, title: task?.title ?? run?.title, runId: run?.id }))}
          />
        </Part>
      ))}
    </Panel>
  );
}
