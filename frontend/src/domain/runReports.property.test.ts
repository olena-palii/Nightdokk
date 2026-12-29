import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { reported, runCaption, runRole, type ReportEvent } from './runReports';
import type { Run } from './types';

const run = fc.record({
  stage: fc.constantFrom('implement', 'review'),
  state: fc.constantFrom('running', 'completed'),
  profile: fc.string(),
});
const given = ({ stage, state, profile }: { stage: string; state: string; profile: string }, category?: Run['category']) =>
  ({ stage, profile, status: { state }, category }) as unknown as Run;

describe('the caption of a run', () => {
  it('is the reviewer during an unfinished agent review and the profile of the run otherwise', () => {
    fc.assert(
      fc.property(run, (input) => {
        const reviewing = input.stage === 'review' && input.state !== 'completed';
        expect(runCaption(given(input))).toBe(reviewing ? 'Reviewer' : input.profile);
      }),
    );
  });

  it('is the manager for the run of a manager, whatever its stage', () => {
    fc.assert(
      fc.property(run, (input) => {
        expect(runRole(given(input, 'manager'))).toBe('Manager');
      }),
    );
  });

  it('changes only the agent line when a run is cancelled, paused, resumed, continued, approved, sent back or answered', () => {
    const events: ReportEvent[] = ['cancel', 'pause', 'resume', 'continue', 'approve', 'changes', 'reply'];
    fc.assert(
      fc.property(fc.constantFrom(...events), fc.string(), (event, report) => {
        const before = { id: 'run-1', report } as unknown as Run;
        const after = reported(before, event);
        expect({ ...after, report: '' }).toEqual({ ...before, report: '' });
        expect(after.report.trim()).not.toBe('');
        expect(after.report).toMatch(/^[A-Z]/);
      }),
    );
  });
});
