import { expect, it } from 'vitest';
import { Ending } from '../core/endings.ts';
import { NotFoundError } from '../core/errors.ts';
import { create } from '../core/model.ts';
import { isClosing } from '../core/session.ts';
import { later } from '../core/time.ts';
import { ID, idOf, NOW } from '../test/samples.ts';
import { anotherSession, storedSession } from '../test/storedSession.ts';
import { SqliteActionRepository } from './actions.ts';
import { SqliteSessionRepository } from './sessions.ts';
import { sql } from './sql.ts';

const LATER = later(NOW, 1000);

function stored() {
  const { database } = storedSession();
  const sessions = new SqliteSessionRepository(database);
  const rows = () =>
    database
      .all(sql`SELECT kind, state, container_id, created_at, ended_at FROM session_actions ORDER BY id`)
      .map((row) => Object.values(row));
  return { sessions, rows, actions: new SqliteActionRepository(database) };
}

it.each([
  ['completed', 'end'],
  ['waiting_input', 'end'],
  ['failed', 'failure'],
  ['paused_limit', 'pause'],
] as const)('an end as %s waits as %s until it is carried out', (state, kind) => {
  const { sessions, rows, actions } = stored();
  const paused = state === 'paused_limit' ? { resume_at: LATER } : null;
  const ending = create(Ending, { state, error: 'Зупинка', stop: null, paused, question_id: 4 });
  actions.saveEnding(ID, 'container', ending, NOW);
  expect(actions.waitingEnding(ID)).toEqual(ending);
  expect(sessions.getSession(ID)).toMatchObject({ ending: true, cancelling: false, archiving: false });
  expect(rows()).toEqual([[kind, 'waiting', 'container', NOW, null]]);
  actions.carriedOut(ID, LATER);
  expect(rows()).toEqual([[kind, 'carried_out', 'container', NOW, LATER]]);
  expect(() => actions.waitingEnding(ID)).toThrow(new NotFoundError(`Session ${ID} has no end that waits`));
  expect(sessions.getSession(ID).ending).toBe(false);
});

it('closing replaces an end that waits, and an archive replaces a cancel', () => {
  const { sessions, rows, actions } = stored();
  actions.saveEnding(ID, 'container', create(Ending, { state: 'completed' }), NOW);
  actions.saveClosing(ID, 'cancel', LATER);
  expect(sessions.getSession(ID)).toMatchObject({ ending: false, cancelling: true, archiving: false });
  actions.saveClosing(ID, 'archive', LATER);
  expect(sessions.getSession(ID)).toMatchObject({ ending: false, cancelling: false, archiving: true });
  expect(rows()).toEqual([
    ['end', 'replaced', 'container', NOW, LATER],
    ['cancel', 'replaced', null, LATER, LATER],
    ['archive', 'waiting', null, LATER, null],
  ]);
});

it.each([
  ['cancel', 'cancel'],
  ['archive', 'archive'],
  ['archive', 'cancel'],
] as const)('a waiting %s refuses a later %s', (first, second) => {
  const { rows, actions } = stored();
  actions.saveClosing(ID, first, NOW);
  expect(() => actions.saveClosing(ID, second, LATER)).toThrow('UNIQUE constraint failed');
  expect(rows()).toEqual([[first, 'waiting', null, NOW, null]]);
});

it('lists the sessions whose action waits, the oldest action first', () => {
  const { sessions, actions } = stored();
  for (const number of [2, 3]) sessions.createSession(anotherSession(number));
  for (const number of [3, 1, 2]) actions.saveClosing(idOf(number), 'cancel', NOW);
  actions.carriedOut(ID, LATER);
  expect(actions.waitingSessions()).toEqual([idOf(3), idOf(2)]);
  expect(isClosing(sessions.getSession(ID))).toBe(false);
});
