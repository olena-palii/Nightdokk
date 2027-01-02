import { expect, it, vi } from 'vitest';
import { ExpectedError, StoppingError } from '../core/errors.ts';
import { ForbiddenPhrases } from '../core/forbidden.ts';
import { isClosing, type Session } from '../core/session.ts';
import { stoppedBy, whileRunning } from './stops.ts';
import { later } from '../core/time.ts';
import { type Budget, everyOrder, type Play } from '../test/orders.ts';
import { RecoveryWorld } from '../test/recoveryWorld.ts';
import { aResumable } from '../test/serviceWorld.ts';
import { type SessionWorld, type Situation, worldsOf } from '../test/sessionWorld.ts';

vi.mock('./forbiddenList.ts', () => ({
  readForbiddenPhrases: () => Promise.resolve(ForbiddenPhrases.from(null)),
  readForbiddenMessage: () => Promise.resolve(''),
}));

type Act = (own: RecoveryWorld) => Promise<unknown>;

const close =
  (kind: 'cancel' | 'archive'): Act =>
  async ({ service, session }) => {
    service.service[kind](session.id);
    await service.runJobs();
  };

const ACTS = {
  launch: async ({ world }) => {
    try {
      await world.launch();
    } catch (error) {
      await world.launches.failStart(world.session.id, String(error));
    }
  },
  reply: ({ service }) => service.reply('go on', [], 1),
  cancel: close('cancel'),
  archive: close('archive'),
  'another reply': ({ service }) => service.reply('go on', [], 1),
  'another cancel': close('cancel'),
  'another archive': close('archive'),
  'finished answer': ({ world }) => world.report('completed'),
  question: ({ world }) => world.report('waiting_input'),
  stall: ({ world }) =>
    world.stops.end(
      world.session.id,
      stoppedBy('stalled'),
      whileRunning(() => true),
    ),
  'returned work': ({ service, session }) => service.service.continueWork(session, 'again', () => undefined),
  resume: ({ service, session }) => service.service.resumeLimit(session.id),
} as const satisfies Record<string, Act>;
type ActName = keyof typeof ACTS;

const calm = (work: () => Promise<unknown>) => async (): Promise<void> => {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof ExpectedError || error instanceof StoppingError)) throw error;
  }
};

const isOver = ({ state, archived_at }: Session): boolean => state === 'cancelled' || archived_at !== null;

async function recoverAsTheServerDoes(own: RecoveryWorld): Promise<void> {
  await own.watch.look(own.node);
  if (!own.watch.isRecovered(own.node)) return;
  await own.carryOutWaiting();
  await calm(() => own.fetches.fetchAll(own.node))();
}

interface AfterTheRestart {
  readonly isCancelled?: boolean;
  readonly answers?: number;
}

async function tell(play: Play, stored: SessionWorld, names: readonly ActName[], after: AfterTheRestart): Promise<string> {
  const { isCancelled = false, answers = Infinity } = after;
  const logs = {
    foldersWithLog: () => Promise.resolve([stored.session.id]),
    compressLeftOver: (ids: Iterable<string>) => {
      expect([[...ids], own.running], 'a log is compressed after its agent has stopped').toEqual([[own.session.id], []]);
      expect(own.session.archived_at, 'only the log of an archived session is compressed').not.toBeNull();
    },
  };
  const own: RecoveryWorld = new RecoveryWorld(aResumable(stored.session.state as Situation, stored, '/nowhere'), logs);
  const { podman } = own;
  let [wasClosed, wasSent, left] = [false, '', Infinity];
  podman.pause = (label, arrives) => {
    if (label.startsWith('start ') && isClosing(own.session)) wasSent = label;
    if (label === 'fetch') expect(own.running, 'no agent runs while the branch is fetched').toEqual([]);
    if (left === 0) podman.isAvailable = false;
    left -= 1;
    return play.pause(label, arrives);
  };
  const check = (): void => {
    wasClosed ||= isClosing(own.session);
    expect(wasSent, 'no start is sent after a cancel is saved').toBe('');
    expect(own.running.length, 'two agents work at once').toBeLessThan(2);
    expect(Math.max(0, ...podman.starts.values()), 'a container is started once').toBeLessThan(2);
    if (own.running.length > 0) expect(own.session.branch_fetch, 'a branch counts as fetched while its agent works').toBeNull();
    if (isOver(own.session)) expect(own.running, 'an agent outlives its session').toEqual([]);
  };
  const restart = () => {
    own.restart();
    left = answers;
    return {
      'the recovery': () => recoverAsTheServerDoes(own),
      ...(isCancelled && { 'a cancel after the restart': calm(() => ACTS.cancel(own)) }),
    };
  };
  const actions = Object.fromEntries(names.map((name) => [name, calm(() => ACTS[name](own))]));
  await play.run(actions, { check, restart });
  [left, podman.isAvailable] = [Infinity, true];
  for (let round = 0; round < 3; round += 1) {
    own.world.now = later(own.world.now, 600_000);
    await recoverAsTheServerDoes(own);
    await own.world.cleanup.stopUnneeded(own.node);
  }
  check();
  const { session } = own;
  expect([session.cancelling, session.archiving, session.ending], 'an accepted action is carried out').toEqual([false, false, false]);
  if (wasClosed) expect(isOver(session), 'an accepted cancel or archive wins').toBe(true);
  expect(session.state, 'no start hangs for ever').not.toBe('provisioning');
  expect(own.running, 'only the agent of a running session works').toEqual(session.state === 'running' ? [session.container_id] : []);
  expect(
    [...podman.all.values()].filter(({ started }) => !started),
    'no container is left that never started',
  ).toEqual([]);
  expect(
    own.records.sessions.listUnfetchedSessions().map(({ id }) => id),
    'the branch is fetched in the end',
  ).not.toContain(session.id);
  return session.state;
}

const SETS: [Situation, ActName[], Budget, string[]][] = [
  ['provisioning', ['launch'], { restarts: 1 }, ['cancelled', 'failed', 'running']],
  ['waiting_input', ['reply'], { restarts: 1 }, ['cancelled', 'running']],
  ['running', ['finished answer'], { restarts: 1 }, ['cancelled', 'completed']],
  ['running', ['archive'], { restarts: 1 }, ['cancelled']],
  ['running', ['question'], { restarts: 1 }, ['cancelled', 'waiting_input']],
  ['running', ['stall'], { restarts: 1 }, ['cancelled', 'failed']],
  ['waiting_input', ['archive'], { restarts: 1 }, ['cancelled', 'waiting_input']],
  ['waiting_input', ['cancel', 'another cancel'], { restarts: 1 }, ['cancelled']],
  ['waiting_input', ['archive', 'another archive'], { restarts: 1 }, ['waiting_input']],
  ['waiting_input', ['reply', 'another reply'], { restarts: 1 }, ['running', 'waiting_input']],
  ['running', ['cancel', 'another cancel'], { restarts: 1 }, ['cancelled']],
  ['running', ['archive', 'another archive'], { restarts: 1 }, ['cancelled']],
  ['completed', ['archive'], { restarts: 1 }, ['completed']],
  ['fetched_step', ['returned work'], { restarts: 1 }, ['cancelled', 'completed', 'running']],
  ['fetched_step', ['returned work'], { restarts: 1, faults: 1, outcomes: ['refused', 'cut off', 'lost'] }, ['completed', 'running']],
  ['completed', ['archive', 'another archive'], { restarts: 1 }, ['completed']],
  ['paused_limit', ['resume'], { restarts: 1, faults: 1, outcomes: ['refused', 'cut off'] }, ['paused_limit', 'running']],
  ['paused_limit', ['archive'], { restarts: 1 }, ['cancelled', 'paused_limit']],
  ['paused_limit', ['resume'], { restarts: 1 }, ['cancelled', 'running']],
  ['provisioning', ['launch', 'cancel'], { restarts: 1 }, ['cancelled', 'failed']],
  ['provisioning', ['launch', 'archive'], { restarts: 1 }, ['cancelled', 'failed']],
  ['waiting_input', ['reply', 'cancel'], { restarts: 1 }, ['cancelled']],
  ['waiting_input', ['reply', 'archive'], { restarts: 1 }, ['cancelled', 'waiting_input']],
  ['waiting_input', ['cancel', 'archive'], { restarts: 1 }, ['cancelled', 'waiting_input']],
  ['paused_limit', ['resume', 'cancel'], { restarts: 1 }, ['cancelled']],
  ['paused_limit', ['resume', 'archive'], { restarts: 1 }, ['cancelled', 'paused_limit']],
  ['running', ['finished answer', 'cancel'], { restarts: 1 }, ['cancelled', 'completed']],
  ['running', ['finished answer', 'archive'], { restarts: 1 }, ['cancelled', 'completed']],
  ['running', ['question', 'cancel'], { restarts: 1 }, ['cancelled']],
  ['running', ['question', 'archive'], { restarts: 1 }, ['cancelled', 'waiting_input']],
  ['running', ['stall', 'cancel'], { restarts: 1 }, ['cancelled', 'failed']],
  ['running', ['stall', 'question'], { restarts: 1 }, ['failed', 'waiting_input']],
  ['running', ['cancel', 'archive'], { restarts: 1 }, ['cancelled']],
  ['running', ['cancel'], { restarts: 1, faults: 1, outcomes: ['refused', 'cut off'] }, ['cancelled']],
  ['waiting_input', ['reply'], { restarts: 1, faults: 1, outcomes: ['refused', 'cut off'] }, ['running', 'waiting_input']],
  ['provisioning', ['launch'], { restarts: 1, faults: 1, outcomes: ['refused', 'cut off'] }, ['failed', 'running']],
];

it.each(SETS)(
  'from %s, a restart at any moment of %j leaves one agent or none, and every accepted action: %j',
  { timeout: 120_000 },
  async (situation, names, budget, ends) => {
    const newWorld = worldsOf();
    const reached = new Set<string>();
    const orders = await everyOrder(
      budget,
      async (play) =>
        void reached.add(await tell(play, newWorld(situation), names, { isCancelled: names.length === 1 && budget.faults === undefined })),
    );
    expect(orders).toBeGreaterThan(20);
    expect([...reached].sort()).toEqual(ends);
  },
);

it.each([
  ['provisioning', 'launch', ['failed', 'running']],
  ['waiting_input', 'reply', ['running', 'waiting_input']],
  ['paused_limit', 'resume', ['paused_limit', 'running']],
  ['running', 'cancel', ['cancelled']],
  ['running', 'question', ['waiting_input']],
  ['completed', 'archive', ['completed']],
  ['fetched_step', 'returned work', ['completed', 'running']],
] as const)('from %s, Podman may go away at any moment after a restart during: %s', { timeout: 120_000 }, async (situation, name, ends) => {
  const newWorld = worldsOf();
  const reached = new Set<string>();
  for (let answers = 0; answers < 6; answers += 1) {
    await everyOrder({ restarts: 1 }, async (play) => void reached.add(await tell(play, newWorld(situation), [name], { answers })));
  }
  expect([...reached].sort()).toEqual(ends);
});
