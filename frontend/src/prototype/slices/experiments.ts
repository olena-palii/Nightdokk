import { useCallback, useMemo, useState } from 'react';
import type { ExperimentRecord } from '@/domain/types';
import { INITIAL_EXPERIMENTS } from '@/mocks/mockData';
import type { ExperimentsStore } from '@/store/experiments';
import type { Setter } from './setter';

function useExperimentActions(setExperiments: Setter<ExperimentRecord[]>) {
  const addExperiment = useCallback(
    (input: Omit<ExperimentRecord, 'id'>): string => {
      const id = `exp-${String(Date.now())}`;
      setExperiments((previous) => [{ id, ...input }, ...previous]);
      return id;
    },
    [setExperiments],
  );

  const updateExperiment = useCallback(
    (id: string, input: Omit<ExperimentRecord, 'id'>) =>
      setExperiments((previous) => previous.map((exp) => (exp.id === id ? { id, ...input } : exp))),
    [setExperiments],
  );

  return useMemo(() => ({ addExperiment, updateExperiment }), [addExperiment, updateExperiment]);
}

export function useMockExperiments() {
  const [experiments, setExperiments] = useState<ExperimentRecord[]>(INITIAL_EXPERIMENTS);
  const actions = useExperimentActions(setExperiments);
  const store = useMemo<ExperimentsStore>(() => ({ experiments, ...actions }), [experiments, actions]);
  return { store };
}
