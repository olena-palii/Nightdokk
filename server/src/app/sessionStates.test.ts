import { expect, it } from 'vitest';
import { InvalidTransitionError } from '../core/errors.ts';
import { create } from '../core/model.ts';
import { Recovery } from '../core/session.ts';
import { NOW } from '../test/samples.ts';
import { aWorld } from '../test/sessionWorld.ts';

const recovery = create(Recovery, { retries: 2 });
const hold = { kind: 'hold', resume_at: NOW, recovery } as const;
const fail = { kind: 'fail', message: 'broken' } as const;

it('a move saves the session with its event, and a forbidden one saves nothing', () => {
  const world = aWorld('provisioning');
  expect(() => world.states.move(world.session, 'completed')).toThrow(InvalidTransitionError);
  expect(world.eventKinds()).toEqual([]);
  const moved = world.states.move(world.session, 'running');
  expect(world.stored()).toEqual(moved);
  expect(world.records.events.listEvents(world.session.id).map(({ payload_json }) => payload_json)).toEqual(['{"state":"running"}']);
});

it('only a session with a container can end its work', () => {
  const world = aWorld('provisioning');
  expect(() => world.states.saveFailure(world.session, 'broken')).toThrow('Only a session with a container can end its work');
});

it('a running session waits with its hold or failure until its container has stopped', () => {
  const held = aWorld('running');
  held.records.sessions.transaction(() => held.states.hold(held.session, hold));
  expect(held.stored()).toMatchObject({ state: 'running', ending: true, recovery, paused_limit: null });
  expect(held.records.actions.waitingEnding(held.session.id)).toMatchObject({ state: 'paused_limit', paused: { resume_at: NOW } });
  const failed = aWorld('running');
  failed.states.hold(failed.session, fail);
  expect(failed.records.actions.waitingEnding(failed.session.id)).toMatchObject({ state: 'failed', error: 'broken', stop: null });
});

it('a paused session gets its new pause or its failure at once', () => {
  const world = aWorld('paused_limit');
  const resume_at = world.now;
  world.states.hold(world.session, { ...hold, resume_at });
  expect(world.stored()).toMatchObject({ state: 'paused_limit', recovery, paused_limit: { resume_at }, ending: false });
  world.states.hold(world.stored(), fail);
  expect(world.stored()).toMatchObject({ state: 'failed', error_message: 'broken', paused_limit: null, finished_at: world.now });
});
