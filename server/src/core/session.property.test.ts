import fc from 'fast-check';
import { expect, it } from 'vitest';
import { aSession, idOf, NOW } from '../test/samples.ts';
import { isClosing, isFinishing, workspaceId } from './session.ts';
import { SessionState } from './stateMachine.ts';

it('session accepts only consistent optional fields', () => {
  fc.assert(
    fc.property(fc.constantFrom(...SessionState.options), fc.boolean(), fc.boolean(), (state, isPaused, isFetched) => {
      const make = () =>
        aSession({
          state,
          paused_limit: isPaused ? { resume_at: NOW } : null,
          branch_fetch: isFetched ? { kind: 'fetched', at: NOW } : null,
        });
      const isValid = isPaused === (state === 'paused_limit') && (!isFetched || ['completed', 'failed', 'cancelled'].includes(state));
      if (isValid) expect(make().state).toBe(state);
      else expect(make).toThrow(/must (only )?be set/);
    }),
  );
});

it('a session works on its own branch or its runs', () => {
  fc.assert(
    fc.property(fc.boolean(), fc.constantFrom(1, 2, 3), (isInRun, owner) => {
      const make = () =>
        aSession({
          orchestrator: isInRun ? { run_id: idOf(2), step_id: 'step' } : null,
          branch_name: `nightdokk/${idOf(owner)}`,
        });
      if (owner === 1 || (isInRun && owner === 2)) expect(workspaceId(make())).toBe(idOf(owner));
      else expect(make).toThrow(`branch_name must be 'nightdokk/${idOf(isInRun ? 2 : 1)}'`);
    }),
  );
});

it('a session that closes is also finishing', () => {
  fc.assert(
    fc.property(fc.boolean(), fc.boolean(), fc.boolean(), (cancelling, archiving, ending) => {
      const session = aSession({ cancelling, archiving, ending });
      expect(isClosing(session)).toBe(cancelling || archiving);
      expect(isFinishing(session)).toBe(cancelling || archiving || ending);
    }),
  );
});
