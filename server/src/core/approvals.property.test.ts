import fc from 'fast-check';
import { expect, it } from 'vitest';
import { aSession, idOf, runFields } from '../test/samples.ts';
import { ApprovalNotAppliedError, ApprovalNotCurrentError, openApproval, requireMoved, requireOpenApproval } from './approvals.ts';
import { InvalidValueError } from './errors.ts';
import { create } from './model.ts';
import { OrchestratorRun, OrchestratorRunState } from './run.ts';

const RUN = idOf(1);
const states = fc.constantFrom(...OrchestratorRunState.options);
const attempts = fc.array(fc.constantFrom('plan', 'implement'), { maxLength: 5 });

const runIn = (state: OrchestratorRunState) => create(OrchestratorRun, { ...runFields, id: RUN, state });
const sessionsOf = (steps: string[]) =>
  steps.map((step_id, number) =>
    aSession({ id: idOf(100 + number), orchestrator: { run_id: RUN, step_id }, state: 'completed', branch_name: `nightdokk/${RUN}` }),
  );

function accepts(check: () => void): boolean {
  try {
    check();
    return true;
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidValueError);
    return false;
  }
}

it('only the latest attempt of a waiting run can be approved', () => {
  fc.assert(
    fc.property(states, attempts, (state, steps) => {
      const run = runIn(state);
      const sessions = sessionsOf(steps);
      const named = [...sessions.map(({ id }) => id), idOf(999)];
      const accepted = named.filter((id) => accepts(() => requireOpenApproval(run, sessions, id)));
      const expected = state === 'waiting_input' && steps.length > 0 ? idOf(99 + steps.length) : undefined;
      expect(accepted).toEqual(expected === undefined ? [] : [expected]);
      expect(openApproval(run, sessions)?.session_id).toBe(expected);
    }),
  );
});

it('a refusal says whether the run waits for something else', () => {
  const sessions = sessionsOf(['plan', 'plan']);
  const older = () => requireOpenApproval(runIn('waiting_input'), sessions, idOf(100));
  expect(older).toThrow(ApprovalNotCurrentError);
  expect(older).toThrow('The run moved on, and newer work waits for your review');
  expect(() => requireOpenApproval(runIn('running'), sessions, idOf(101))).toThrow('Orchestrator run is not waiting for approval');
});

it('an approved run that still waits is reported', () => {
  fc.assert(
    fc.property(states, (state) => {
      const check = () => requireMoved(runIn(state));
      if (state === 'waiting_input') expect(check).toThrow(ApprovalNotAppliedError);
      else check();
    }),
  );
});
