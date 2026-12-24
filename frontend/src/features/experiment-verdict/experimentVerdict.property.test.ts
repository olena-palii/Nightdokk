import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { dayBefore } from '@/domain/today';
import type { ExperimentRecord, ExperimentStatus } from '@/domain/types';
import type { ExperimentImpact, MetricDelta } from '@/features/experiment-impact/experimentImpact';
import { experimentVerdict, type VerdictKind } from './experimentVerdict';

const KINDS: Record<VerdictKind, true> = {
  helped: true,
  worse: true,
  mixed: true,
  'no-change': true,
  'too-early': true,
  'no-baseline': true,
  'not-started': true,
  stopped: true,
};

const delta: fc.Arbitrary<MetricDelta> = fc.record({
  key: fc.constant('avg_rounds' as const),
  label: fc.string(),
  before: fc.string(),
  after: fc.string(),
  deltaText: fc.string(),
  direction: fc.constantFrom('better' as const, 'worse' as const, 'neutral' as const),
});

const impact: fc.Arbitrary<ExperimentImpact> = fc.record({
  sampleBefore: fc.nat(),
  sampleAfter: fc.nat(),
  deltas: fc.array(delta, { maxLength: 4 }),
  sideEffects: fc.array(fc.string()),
});

const experiment = (status: fc.Arbitrary<ExperimentStatus>, age: fc.Arbitrary<number>): fc.Arbitrary<ExperimentRecord> =>
  fc.record({ status, age }).map(({ status: drawn, age: days }) => ({
    id: 'exp',
    title: 'Invented change',
    category: 'workflow',
    status: drawn,
    startAt: `${dayBefore(days)}T09:00`,
    projectIds: [],
    agentTags: [],
    issueTags: [],
  }));

const anyStatus = fc.constantFrom<ExperimentStatus>('active', 'scheduled', 'success', 'failed', 'canceled');
const anyExperiment = experiment(anyStatus, fc.integer({ min: -30, max: 400 }));

describe('experimentVerdict', () => {
  it('returns exactly one known verdict for any metrics', () => {
    fc.assert(
      fc.property(anyExperiment, impact, fc.nat(), (exp, measured, cameBack) => {
        const verdict = experimentVerdict(exp, measured, cameBack);
        expect(Object.keys(KINDS)).toContain(verdict.kind);
        expect(verdict.label).not.toBe('');
      }),
    );
  });

  it('is "Too early" during the waiting period, whatever the metrics say', () => {
    fc.assert(
      fc.property(experiment(fc.constant('active'), fc.integer({ min: 0, max: 2 })), impact, fc.nat(), (exp, measured, cameBack) => {
        expect(experimentVerdict(exp, measured, cameBack).kind).toBe('too-early');
      }),
    );
  });

  it('is never "Too early" after the waiting period or for a closed or scheduled experiment', () => {
    const settled = fc.oneof(
      experiment(fc.constant('active'), fc.integer({ min: 3, max: 400 })),
      experiment(fc.constantFrom('scheduled', 'success', 'failed', 'canceled'), fc.integer({ min: -30, max: 400 })),
    );
    fc.assert(
      fc.property(settled, impact, fc.nat(), (exp, measured, cameBack) => {
        expect(experimentVerdict(exp, measured, cameBack).kind).not.toBe('too-early');
      }),
    );
  });

  it('gives the same output for the same input', () => {
    fc.assert(
      fc.property(anyExperiment, impact, fc.nat(), (exp, measured, cameBack) => {
        expect(experimentVerdict(structuredClone(exp), structuredClone(measured), cameBack)).toEqual(
          experimentVerdict(exp, measured, cameBack),
        );
      }),
    );
  });
});
