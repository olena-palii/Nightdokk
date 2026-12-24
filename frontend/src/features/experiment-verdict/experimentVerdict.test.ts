import { describe, expect, it } from 'vitest';
import type { ExperimentRecord } from '@/domain/types';
import type { ExperimentImpact, MetricDelta } from '@/features/experiment-impact/experimentImpact';
import { experimentVerdict, sinceText, type VerdictKind } from './experimentVerdict';

const experiment = (fields: Partial<ExperimentRecord> = {}): ExperimentRecord => ({
  id: 'exp',
  title: 'Invented change',
  category: 'workflow',
  status: 'active',
  startAt: '2026-12-01T09:00',
  projectIds: [],
  agentTags: [],
  issueTags: [],
  ...fields,
});

const delta = (direction: MetricDelta['direction'], label = 'Avg rounds'): MetricDelta => ({
  key: 'avg_rounds',
  label,
  before: '3',
  after: '2',
  deltaText: '-33%',
  direction,
});

const impact = (...deltas: MetricDelta[]): ExperimentImpact => ({ sampleBefore: 4, sampleAfter: 4, deltas, sideEffects: [] });

describe('experimentVerdict', () => {
  const cases: Record<VerdictKind, [Partial<ExperimentRecord>, ExperimentImpact, string]> = {
    helped: [{}, impact(delta('better')), 'Helped'],
    worse: [{}, impact(delta('worse')), 'Got worse'],
    mixed: [{}, impact(delta('neutral'), delta('better'), delta('worse')), 'Mixed'],
    'no-change': [{}, impact(delta('neutral')), 'No change'],
    'too-early': [{ startAt: '2026-12-12T09:00' }, impact(delta('better')), 'Too early'],
    'no-baseline': [{}, impact(), 'Nothing to compare'],
    'not-started': [{ status: 'scheduled', startAt: '2026-12-20T09:00' }, impact(), 'Not started'],
    stopped: [{ status: 'canceled', endAt: '2026-12-02T09:00' }, impact(delta('better')), 'Stopped'],
  };

  it.each(Object.entries(cases))('says %s', (kind, [fields, measured, label]) => {
    const verdict = experimentVerdict(experiment(fields), measured, 0);
    expect([verdict.kind, verdict.label]).toEqual([kind, label]);
    expect(verdict.sentence).not.toBe('');
  });

  it('lets the first watched metric decide and names the price', () => {
    const verdict = experimentVerdict(experiment(), impact(delta('better'), delta('worse', 'Avg tokens')), 0);
    expect(verdict.kind).toBe('helped');
    expect(verdict.sentence).toContain('The price: Avg tokens');
  });

  it('puts what came back inside the waiting period into the one "Too early" verdict', () => {
    const verdict = experimentVerdict(experiment({ startAt: '2026-12-12T09:00' }), impact(delta('better')), 1);
    expect(verdict.label).toBe('Too early · 1 came back');
  });

  it('judges from the third day on', () => {
    expect(experimentVerdict(experiment({ startAt: '2026-12-11T09:00' }), impact(delta('better')), 0).kind).toBe('too-early');
    expect(experimentVerdict(experiment({ startAt: '2026-12-10T09:00' }), impact(delta('better')), 0).kind).toBe('helped');
  });

  it('does not wait for an experiment its owner already closed', () => {
    const closed = experiment({ status: 'success', startAt: '2026-12-12T09:00', endAt: '2026-12-13T09:00' });
    expect(experimentVerdict(closed, impact(delta('better')), 0).ownerCall).toBe('You closed it as a success. The numbers agree.');
  });
});

describe('sinceText', () => {
  it('says the day during the waiting period, with no alarm', () => {
    expect(sinceText(experiment({ startAt: '2026-12-13T09:00' }), 0)).toEqual({ text: 'Too early · day 0', alert: false });
    expect(sinceText(experiment({ startAt: '2026-12-13T09:00' }), 2)).toEqual({ text: 'Too early · 2 came back', alert: false });
  });

  it('raises what came back once the waiting period is over', () => {
    expect(sinceText(experiment(), 2)).toEqual({ text: '2 came back', alert: true });
  });

  it('does not claim the change is holding when nothing came back', () => {
    expect(sinceText(experiment(), 0)).toEqual({ text: 'None came back · 12 days', alert: false });
  });
});
