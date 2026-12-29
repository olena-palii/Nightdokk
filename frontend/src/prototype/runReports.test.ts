import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { reported, type ReportEvent } from '@/domain/runReports';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { finishBlindRun } from './blindRuns';
import { decideToolCall } from './decideToolCall';

const START_LINE = "I'm getting started on this run.";
const EVENTS: ReportEvent[] = ['cancel', 'pause', 'resume', 'continue', 'approve', 'changes', 'reply', 'allowed', 'denied', 'finished'];
const LINES = new Map(EVENTS.map((event) => [event, reported(INITIAL_RUNS[0] ?? ({} as never), event).report]));

function waitingCall(run: (typeof INITIAL_RUNS)[number]): string | null {
  for (const event of run.stream) if ('call' in event && event.call?.status === 'awaiting_approval') return event.call.id;
  return null;
}

describe('the agent line of a run', () => {
  it('never says it is getting started on a run that has finished, failed or been cancelled', () => {
    const stale = INITIAL_RUNS.filter(
      (run) => ['completed', 'failed', 'cancelled'].includes(run.status.state) && run.report === START_LINE,
    );
    expect(stale.map(({ id }) => id)).toEqual([]);
  });

  it('speaks for the state a run reaches after any step you take', () => {
    fc.assert(
      fc.property(fc.constantFrom(...INITIAL_RUNS), fc.constantFrom(...EVENTS), (run, event) => {
        expect(reported(run, event).report).toBe(LINES.get(event));
      }),
    );
  });

  it('says so after you allow or deny the last waiting tool call, and when a blind test round finishes', () => {
    for (const run of INITIAL_RUNS) {
      const call = waitingCall(run);
      if (call && (run.origin ?? 'nightdokk') === 'nightdokk') {
        expect(decideToolCall(run, call, true).report).toBe(LINES.get('allowed'));
        expect(decideToolCall(run, call, false, 'not now').report).toBe(LINES.get('denied'));
      }
      expect(finishBlindRun(run).report).toBe(LINES.get('finished'));
    }
  });
});
