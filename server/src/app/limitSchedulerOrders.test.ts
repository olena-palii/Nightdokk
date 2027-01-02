import { expect, it, vi } from 'vitest';
import { ExpectedError, StoppingError } from '../core/errors.ts';
import { later } from '../core/time.ts';
import { HOUR, LimitWorld } from '../test/limitWorld.ts';
import { type Budget, everyOrder, type Play } from '../test/orders.ts';
import { aResumable } from '../test/serviceWorld.ts';
import { type SessionWorld, type Situation, worldsOf } from '../test/sessionWorld.ts';

const close = (kind: 'cancel' | 'archive') => async (world: LimitWorld) => {
  world.inner.service[kind](world.session.id);
  await world.inner.runJobs();
};

const ACTS = {
  tick: (world) => world.scheduler.tick(),
  'a finished answer': (world) => world.inner.world.report('completed'),
  'another resume': (world) => world.inner.service.resumeLimit(world.session.id),
  cancel: close('cancel'),
  archive: close('archive'),
} as const satisfies Record<string, (world: LimitWorld) => Promise<unknown>>;
type ActName = keyof typeof ACTS;

const calm = (work: () => Promise<unknown>) => async (): Promise<void> => {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof ExpectedError || error instanceof StoppingError)) throw error;
  }
};

async function carryOutWaiting({ inner }: LimitWorld): Promise<void> {
  inner.waitingActions.carryOutWaiting();
  await inner.runJobs();
}

function seeOnlyOwn(world: LimitWorld): void {
  const { sessions } = world.inner.records;
  const [running, resumable] = [sessions.listRunningSessions.bind(sessions), sessions.listResumableSessions.bind(sessions)];
  const { id } = world.session;
  vi.spyOn(sessions, 'listRunningSessions').mockImplementation((...asked) => running(...asked).filter((session) => session.id === id));
  vi.spyOn(sessions, 'listResumableSessions').mockImplementation(() => resumable().filter((session) => session.id === id));
}

function beSilentForAnHour(world: LimitWorld): void {
  const { readers } = world.inner.reading;
  vi.spyOn(readers, 'startMissing').mockResolvedValue();
  vi.spyOn(readers, 'quietFrom').mockReturnValue(later(world.inner.world.now, -HOUR));
}

async function tell(play: Play, own: SessionWorld, situation: Situation, names: readonly ActName[]): Promise<string> {
  const world = new LimitWorld(aResumable(situation, own, '/nowhere'));
  seeOnlyOwn(world);
  const silent = world.session.container_id;
  world.pass(2 * HOUR);
  world.connections.brokeAt = world.inner.world.now;
  beSilentForAnHour(world);
  own.podman.pause = (label, arrives) => play.pause(label, arrives);
  world.connections.duringLook = () => play.pause('the connection answers', () => undefined);
  const running = (): string[] => own.podman.running(world.session.id);
  const check = (): void => {
    expect(running().length, 'two agents work at once').toBeLessThan(2);
    const { state, archived_at } = world.session;
    if (state === 'cancelled' || archived_at !== null) expect(running(), 'an agent outlives its session').toEqual([]);
  };
  const restart = () => {
    world.restart();
    beSilentForAnHour(world);
    return { 'a tick after the restart': calm(() => world.scheduler.tick()) };
  };
  await play.run(Object.fromEntries(names.map((name) => [name, calm(() => ACTS[name](world))])), { check, restart });
  await carryOutWaiting(world);
  check();
  const { session } = world;
  expect([session.cancelling, session.archiving, session.ending], 'an accepted action is carried out').toEqual([false, false, false]);
  if (session.state === 'running') {
    expect(running()).toEqual([session.container_id]);
    expect(session.container_id, 'the silent agent does not go on').not.toBe(silent);
  }
  return session.archived_at === null ? session.state : `${session.state}, archived`;
}

const SETS: [Situation, ActName[], Budget, string[]][] = [
  ['running', ['tick'], { faults: 1 }, ['paused_limit']],
  ['running', ['tick', 'cancel'], { faults: 1 }, ['cancelled']],
  ['running', ['tick', 'archive'], { faults: 1 }, ['cancelled, archived', 'paused_limit, archived']],
  ['running', ['tick', 'a finished answer'], { faults: 1 }, ['completed', 'paused_limit']],
  ['running', ['tick', 'a finished answer', 'cancel'], {}, ['cancelled', 'completed']],
  ['running', ['tick'], { restarts: 1 }, ['paused_limit', 'running']],
  ['paused_limit', ['tick'], { faults: 1 }, ['paused_limit', 'running']],
  ['paused_limit', ['tick', 'another resume'], { faults: 1 }, ['paused_limit', 'running']],
  ['paused_limit', ['tick', 'another resume', 'cancel'], {}, ['cancelled']],
  ['paused_limit', ['tick', 'archive'], { faults: 1 }, ['cancelled, archived', 'paused_limit, archived']],
];

it.each(SETS)(
  'from %s, a look of the scheduler keeps one agent and every accepted action in every order: %j, %j',
  { timeout: 120_000 },
  async (situation, names, budget, ends) => {
    const newWorld = worldsOf();
    const reached = new Set<string>();
    await everyOrder(budget, async (play) => void reached.add(await tell(play, newWorld(situation), situation, names)));
    expect([...reached].sort()).toEqual(ends);
  },
);
