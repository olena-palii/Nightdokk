import { useMemo } from 'react';
import { currentWave, managerState, type Manager, type ManagerState } from '@/domain/managers';
import { planWaves, type PlanWave, type Wave } from '@/domain/planWaves';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';

export interface Plan {
  waves: PlanWave[];
  current: PlanWave | null;
  state: ManagerState;
}

export function usePlanOf(): (manager: Pick<Manager, 'waves'>) => Plan {
  const { tickets } = useBoardsStore();
  const { runs } = useRunsStore();
  return useMemo(() => {
    const byId = new Map(runs.map((run) => [run.id, run]));
    return ({ waves: planned }: { waves: readonly Wave[] }) => {
      const waves = planWaves(planned, tickets, byId);
      return { waves, current: currentWave(waves), state: managerState(waves) };
    };
  }, [tickets, runs]);
}
