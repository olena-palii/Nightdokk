import fc from 'fast-check';
import { expect, it } from 'vitest';
import {
  archiveDay,
  listedSessionKind,
  listedSessionTab,
  sessionsOnTab,
  sessionStatus,
  sessionTrouble,
  showsFailure,
  type ListedSession,
} from './listedSessions';
import { STATE_LABEL, type ListedState } from './orchestratorRuns';

const instant = fc
  .date({ min: new Date('2026-01-01'), max: new Date('2026-12-31'), noInvalidDate: true })
  .map((date) => date.toISOString());
const maybe = <T>(value: fc.Arbitrary<T>) => fc.option(value, { nil: null });

const session: fc.Arbitrary<ListedSession> = fc.record({
  id: fc.uuid(),
  title: fc.string(),
  agent: fc.string(),
  branch: fc.string(),
  state: fc.constantFrom(...(Object.keys(STATE_LABEL) as ListedState[])),
  reason: maybe(
    fc.oneof(
      fc.record({ kind: fc.constantFrom('node_unavailable' as const, 'no_connection' as const, 'cancelling' as const) }),
      fc.record({ kind: fc.constant('session_failed' as const), error: maybe(fc.string({ minLength: 1 })) }),
      fc.record({ kind: fc.constant('usage_limit' as const), resume_at: instant }),
    ),
  ),
  question: maybe(fc.record({ session_id: fc.uuid(), id: fc.nat(), prompt: fc.string({ minLength: 1 }) })),
  tags: fc.array(fc.string()),
  usage: maybe(fc.record({ input_tokens: fc.nat(), output_tokens: fc.nat() })),
  step: maybe(fc.record({ runId: fc.uuid(), name: fc.string() })),
  started_at: maybe(instant),
  finished_at: maybe(instant),
  updated_at: instant,
  archived_at: maybe(instant),
  archiving: fc.boolean(),
});

it('shows every session on exactly one tab, archived ones by their day with the newest first', () => {
  fc.assert(
    fc.property(fc.uniqueArray(session, { selector: ({ id }) => id }), (all) => {
      const archived = sessionsOnTab(all, 'archived');
      const ids = [...sessionsOnTab(all, 'active'), ...archived].map(({ id }) => id);
      expect(ids.sort()).toEqual(all.map(({ id }) => id).sort());
      const times = archived.map(({ archived_at }) => Date.parse(archived_at ?? ''));
      expect(times).toEqual([...times].sort((a, b) => b - a));
      expect(archived.every((item) => /^\d{4}-\d\d-\d\d$/.test(archiveDay(item)))).toBe(true);
    }),
  );
});

it('finds a session by its id, and names its kind by its run', () => {
  fc.assert(
    fc.property(session, (item) => {
      expect(sessionsOnTab([item], listedSessionTab(item), item.id)).toEqual([item]);
      expect(listedSessionKind(item) === 'orchestrator').toBe(item.step !== null);
    }),
  );
});

it('always says something, and asks nothing of you once a session is archived', () => {
  fc.assert(
    fc.property(session, (item) => {
      expect(sessionStatus(item).text).not.toBe('');
      if (item.archived_at !== null) {
        expect(sessionStatus(item).lead).toBeNull();
        expect(sessionTrouble(item) !== null).toBe(item.state === 'failed');
      }
    }),
  );
});

it('shows a failure except while the session is being archived', () => {
  fc.assert(
    fc.property(session, (item) => {
      const notice = item.archiving && item.archived_at === null;
      expect(showsFailure(item)).toBe(item.state === 'failed' && !notice);
      expect(sessionTrouble(item)?.tone === 'danger').toBe(showsFailure(item));
    }),
  );
});
