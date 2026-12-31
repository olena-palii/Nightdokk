import fc from 'fast-check';
import { expect, it } from 'vitest';
import {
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
} from './listedRuns';
import { RUN_STAGES, STATE_LABEL, type ListedRun, type ListedState } from './orchestratorRuns';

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
    ),
  ),
  stage: fc.constantFrom(...RUN_STAGES),
  approval: fc.constant(null),
  question: maybe(fc.record({ session_id: fc.uuid(), id: fc.nat(), prompt: fc.string({ minLength: 1 }) })),
  current_step_id: maybe(fc.string({ minLength: 1 })),
  usage: fc.record({ input_tokens: fc.nat(), output_tokens: fc.nat() }),
  created_at: instant,
  started_at: maybe(instant),
  finished_at: maybe(instant),
  updated_at: instant,
});
const runs = fc.uniqueArray(listedRun, { selector: (run) => run.id });

it('shows every run on exactly one tab', () => {
  fc.assert(
    fc.property(runs, (all) => {
      const shown = (['requests', 'orchestrators', 'done'] as const).flatMap((tab) => runsOnTab(all, tab));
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
      expect(listedSignal(run).label).toBe(STATE_LABEL[shownState(run)]);
      expect(listedTab({ state: shownState(run) })).toBe(listedTab(run));
      const current = RUN_STAGES.indexOf(run.stage);
      expect(listedStages(run).map(({ state }) => state === 'done')).toEqual(RUN_STAGES.map((_, index) => index < current));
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

it('marks trouble exactly on a run that failed, waits for you or is held up', () => {
  fc.assert(
    fc.property(listedRun, (run) => {
      const troubled = ['failed', 'waiting_input', 'paused_limit'].includes(shownState(run));
      expect(listedTrouble(run, []) !== null).toBe(troubled);
    }),
  );
});
