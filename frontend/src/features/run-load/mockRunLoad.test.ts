import { describe, expect, it } from 'vitest';
import { isNearCeiling, loadResources } from '@/domain/runLoad';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { CONTAINER_CEILING, mockRunLoad } from '@/mocks/runLoad';

const loads = INITIAL_RUNS.flatMap((run) => {
  const load = mockRunLoad(run);
  return load ? [{ run, load }] : [];
});

describe('seed run load', () => {
  it('gives a run the same load every time', () => {
    expect(loads.map(({ run }) => mockRunLoad(structuredClone({ ...run, artifacts: [], stream: [] })))).toEqual(
      loads.map(({ load }) => load),
    );
  });

  it('measures every run of ours that reached a step', () => {
    const reached = INITIAL_RUNS.filter(
      (run) => (run.origin ?? 'nightdokk') === 'nightdokk' && run.steps.some((step) => step.attempts > 0),
    );
    expect(loads.map(({ run }) => run.id)).toEqual(reached.map((run) => run.id));
  });

  it('puts each peak on a step the run reached, under the ceiling', () => {
    for (const { run, load } of loads) {
      for (const resource of loadResources) {
        const { stepId, value } = load.peak[resource];
        expect(run.steps.find((step) => step.id === stepId)?.attempts).toBeGreaterThan(0);
        expect(value ?? Infinity).toBeLessThanOrEqual(CONTAINER_CEILING[resource]);
      }
    }
  });

  it('shows a current load only for a working run', () => {
    const current = loads.filter(({ load }) => load.current);
    expect(current.length).toBeGreaterThan(0);
    expect(current.filter(({ run }) => run.status.state !== 'running')).toEqual([]);
  });

  it('has a seed run that peaked near the memory ceiling', () => {
    expect(loads.filter(({ load }) => isNearCeiling(load.peak.memoryGb.value ?? 0, CONTAINER_CEILING.memoryGb))).not.toEqual([]);
  });
});
