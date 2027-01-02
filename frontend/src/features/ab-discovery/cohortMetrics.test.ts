import { describe, expect, it } from 'vitest';
import type { EffortLevel } from '@/domain/effort';
import type { ExperimentRecord, Run } from '@/domain/types';
import { EMPTY_COHORT_FILTER } from '@/features/cohort-filter/cohortTypes';
import { createRun } from '@/mocks/createRun';
import { filterCohort } from '@/features/cohort-filter/filterCohort';
import { runDiscoveryAnalysis } from './cohortMetrics';

const sonnet = (id: string, effort: EffortLevel, model: Run['model'] = 'claude-sonnet', modelVersion = '5.6'): Run =>
  createRun({
    id,
    projectId: 'nightdokk',
    title: id,
    model,
    modelVersion,
    effort,
    status: { state: 'completed' },
    stage: 'review',
    now: '',
    branch: id,
    steps: [
      {
        id: `${id}-s`,
        label: 'Implement',
        model,
        modelVersion,
        effort,
        agent: 'coder',
        state: 'done',
        attempts: 1,
        minutes: 5,
        tokens: effort === 'high' ? 90_000 : 40_000,
        costUsd: null,
      },
    ],
  });

const runs = [
  sonnet('a', 'medium'),
  sonnet('b', 'medium'),
  sonnet('c', 'high'),
  sonnet('d', 'high'),
  sonnet('e', 'medium', 'claude-opus'),
  sonnet('f', 'medium', 'claude-sonnet', '5.5'),
];

describe('effort in cohorts', () => {
  it('compares no efforts for a run without a model version, which would take in every version', () => {
    const unversioned = { ...sonnet('g', 'medium'), steps: [], modelVersion: null };
    const effortFindings = (of: Run[]) => runDiscoveryAnalysis(of, []).filter(({ id }) => id.startsWith('cluster-effort-'));
    expect(effortFindings([...runs, unversioned]).map(({ id }) => id)).toEqual(effortFindings(runs).map(({ id }) => id));
  });

  it('compares the same model at different efforts separately', () => {
    const at = (effort: EffortLevel) =>
      filterCohort(runs, { ...EMPTY_COHORT_FILTER, model: 'claude-sonnet', modelVersion: '5.6', effort }).map((run) => run.id);
    expect(at('medium')).toEqual(['a', 'b']);
    expect(at('high')).toEqual(['c', 'd']);
    expect(filterCohort(runs, { ...EMPTY_COHORT_FILTER, effort: 'medium' })).toHaveLength(4);
  });

  it("offers a comparison of one model's lightest and heaviest efforts", () => {
    const finding = runDiscoveryAnalysis(runs, []).find((item) => item.id === 'cluster-effort-claude-sonnet@5.6');
    expect(finding?.compare?.a).toMatchObject({ model: 'claude-sonnet', modelVersion: '5.6', effort: 'medium' });
    expect(finding?.compare?.b).toMatchObject({ model: 'claude-sonnet', modelVersion: '5.6', effort: 'high' });
  });
});

describe('experiments among the findings', () => {
  const experiment = (id: string, status: ExperimentRecord['status'], runsBefore = 0, runsAfter = 0) => ({
    exp: { id, title: id, category: 'skill' as const, status, startAt: '2026-12-08T10:00', projectIds: [], agentTags: [], issueTags: [] },
    runsBefore,
    runsAfter,
  });

  it('lists only those with an outcome, also when newer ones are still running', () => {
    const waiting = ['w1', 'w2', 'w3', 'w4'].map((id) => experiment(id, 'active'));
    const stopped = [experiment('later', 'scheduled'), experiment('stopped', 'canceled')];
    const findings = runDiscoveryAnalysis([], [...waiting, ...stopped, experiment('won', 'success'), experiment('lost', 'failed')]);
    expect(findings.map((item) => item.title)).toEqual(['Marked successful: won', 'Marked failed: lost']);
  });

  it('takes the confidence from the side with fewer runs', () => {
    const findings = runDiscoveryAnalysis(
      [],
      [
        experiment('a', 'success', 20, 30),
        experiment('b', 'failed', 30, 8),
        experiment('c', 'success', 7, 30),
        experiment('d', 'failed', 30, 0),
      ],
    );
    expect(findings.map((item) => item.confidence)).toEqual(['high', 'medium', 'low', 'low']);
  });
});

it('filters a family as a whole or one of its versions', () => {
  const ids = (modelVersion: string) =>
    filterCohort(runs, { ...EMPTY_COHORT_FILTER, model: 'claude-sonnet', modelVersion }).map((run) => run.id);
  expect(ids('all')).toEqual(['a', 'b', 'c', 'd', 'f']);
  expect(ids('5.5')).toEqual(['f']);
});
