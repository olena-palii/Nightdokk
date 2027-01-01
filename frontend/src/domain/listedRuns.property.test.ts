import fc from 'fast-check';
import { expect, it } from 'vitest';
import {
  isReadyForYou,
  listedSignal,
  listedStages,
  listedStatus,
  listedTab,
  listedTrouble,
  localDay,
  runsOnTab,
  secondsSoFar,
  shortId,
  shownState,
  tokensOf,
  workLabel,
} from './listedRuns';
import { READY_LABEL, RUN_STAGES, STATE_LABEL, type ListedRun, type ListedState, type RunStageId } from './orchestratorRuns';
import type { RunStep } from './runDetails';

const states = Object.keys(STATE_LABEL) as ListedState[];
const instant = fc
  .date({ min: new Date('2026-01-01'), max: new Date('2026-12-31'), noInvalidDate: true })
  .map((date) => date.toISOString());
const maybe = <T>(value: fc.Arbitrary<T>) => fc.option(value, { nil: null });

const listedRun: fc.Arbitrary<ListedRun> = fc.record({
  id: fc.uuid(),
  title: fc.string(),
  state: fc.constantFrom(...states),
  reason: maybe(
    fc.oneof(
      fc.record({ kind: fc.constantFrom('node_unavailable' as const, 'no_connection' as const, 'cancelling' as const) }),
      fc.record({ kind: fc.constant('session_failed' as const), error: maybe(fc.string()) }),
      fc.record({ kind: fc.constant('step_failed' as const), step_id: fc.string({ minLength: 1 }) }),
      fc.record({
        kind: fc.constant('held' as const),
        hold: fc.record({
          kind: fc.constantFrom('disk_full' as const, 'usage_limit' as const),
          message: fc.string({ minLength: 1 }),
          until: maybe(instant),
        }),
      }),
    ),
  ),
  stage: fc.constantFrom(...RUN_STAGES),
  skipped_stages: fc.subarray(['checks', 'agent_review'] as const),
  approval: maybe(fc.record({ session_id: fc.uuid() })),
  pull_request: maybe(
    fc.record({
      commit: fc.constant('a'.repeat(40)),
      number: maybe(fc.nat()),
      url: fc.constant(null),
      state: fc.constantFrom(null, 'open' as const),
      judgement: maybe(fc.record({ verdict: fc.constantFrom('waiting', 'passed', 'broken') })),
      problem: fc.constantFrom(null, 'unreachable'),
      message: fc.constant(null),
      question: fc.constantFrom(null, 'broken' as const, 'signed_out' as const),
    }),
  ),
  question: maybe(fc.record({ session_id: fc.uuid(), id: fc.nat(), prompt: fc.string({ minLength: 1 }) })),
  usage: fc.record({ input_tokens: fc.nat(), output_tokens: fc.nat() }),
  created_at: instant,
  started_at: maybe(instant),
  finished_at: maybe(instant),
  updated_at: instant,
});
const skips = (run: ListedRun, id: RunStageId) => run.skipped_stages.includes(id);
const runs = fc.uniqueArray(listedRun, { selector: (run) => run.id });

it('shows every run on exactly one tab', () => {
  fc.assert(
    fc.property(runs, (all) => {
      const shown = (['requests', 'ready', 'orchestrators', 'done'] as const).flatMap((tab) => runsOnTab(all, tab));
      expect(shown.map((run) => run.id).sort()).toEqual(all.map((run) => run.id).sort());
    }),
  );
});

it('always finds a run by its id', () => {
  fc.assert(
    fc.property(listedRun, (run) => {
      expect(runsOnTab([run], listedTab(run), shortId(run.id))).toEqual([run]);
    }),
  );
});

it('always says something about a run, and shows no stage as passed after the current one', () => {
  fc.assert(
    fc.property(listedRun, (run) => {
      const { lead, text } = listedStatus(run);
      expect(`${lead ?? ''}${text}`).not.toBe('');
      expect(listedSignal(run).label).toBe(isReadyForYou(run) ? READY_LABEL : STATE_LABEL[shownState(run)]);
      expect(listedTab({ ...run, state: shownState(run) })).toBe(listedTab(run));
      const current = RUN_STAGES.indexOf(run.stage);
      const passed = listedStages(run).map(({ state }) => state === 'done');
      const isOver = run.state === 'completed' && run.stage === 'review';
      expect(passed).toEqual(RUN_STAGES.map((id, index) => (index < current ? !skips(run, id) : index === current && isOver)));
    }),
  );
});

it('never counts a time below zero, nor for a run that has not started', () => {
  fc.assert(
    fc.property(listedRun, instant, (run, now) => {
      const seconds = secondsSoFar(run, Date.parse(now));
      expect(seconds === null).toBe(run.started_at === null);
      expect(seconds ?? 0).toBeGreaterThanOrEqual(0);
      expect(tokensOf(run)).toBeGreaterThanOrEqual(run.usage.output_tokens);
    }),
  );
});

it('names the day of the moment in local time', () => {
  fc.assert(
    fc.property(instant, (at) => {
      const moment = new Date(at);
      const [year, month, day] = localDay(moment).split('-').map(Number);
      expect([year, month, day]).toEqual([moment.getFullYear(), moment.getMonth() + 1, moment.getDate()]);
    }),
  );
});

it('marks trouble exactly on a run that failed, asks you or is held up', () => {
  fc.assert(
    fc.property(listedRun, (run) => {
      const held = run.state === 'queued' && run.reason?.kind === 'held';
      const troubled = held || (!isReadyForYou(run) && ['failed', 'waiting_input', 'paused_limit'].includes(shownState(run)));
      expect(listedTrouble(run, []) !== null).toBe(troubled);
    }),
  );
});

it('gives every session of a run a name of its own, without the name of its step', () => {
  fc.assert(
    fc.property(fc.array(fc.string().map((step_id) => ({ step_id }) as RunStep)), (steps) => {
      const labels = steps.map((_, index) => workLabel(steps, index));
      expect(new Set(labels).size).toBe(steps.length);
      expect(labels.every((label) => /^Work( \d+)?$/.test(label))).toBe(true);
    }),
  );
});
