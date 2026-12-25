import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useExperimentsStore } from '@/store/experiments';
import { useInsightsStore } from '@/store/insights';
import { useIssuesStore } from '@/store/issues';
import { useRunsStore } from '@/store/runs';
import { computeExperimentImpact } from './experimentImpact';

function useImpactSources() {
  return { ...useExperimentsStore(), ...useRunsStore(), ...useIssuesStore(), ...useInsightsStore() };
}

function mockStore() {
  const current: { store: ReturnType<typeof useImpactSources> | null } = { store: null };
  function Probe() {
    current.store = useImpactSources();
    return null;
  }
  render(
    <PrototypeStoreProvider>
      <Probe />
    </PrototypeStoreProvider>,
  );
  if (!current.store) throw new Error('The store is not rendered');
  return current.store;
}

it("splits runs at the experiment's start, not in half", () => {
  const { experiments, runs, issues, history, agentTelemetry, skillInvocations } = mockStore();
  const active = experiments.find((exp) => exp.status === 'active');
  if (!active) throw new Error('The mocks need an active experiment');
  const impactFrom = (startAt: string) =>
    computeExperimentImpact({ exp: { ...active, startAt }, runs, issues, history, agentTelemetry, skillInvocations });

  const beforeAnyRun = impactFrom('2020-01-01T00:00');
  expect([beforeAnyRun.sampleBefore, beforeAnyRun.sampleAfter]).toEqual([0, runs.length]);

  const betweenRuns = impactFrom('2026-12-09T00:00');
  expect([betweenRuns.sampleBefore, betweenRuns.sampleAfter]).toEqual([18, 63]);

  const afterEveryRun = impactFrom('2030-01-01T00:00');
  expect([afterEveryRun.sampleBefore, afterEveryRun.sampleAfter]).toEqual([runs.length, 0]);
});
