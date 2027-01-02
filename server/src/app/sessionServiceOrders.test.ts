import { expect, it } from 'vitest';
import { ExpectedError, StoppingError } from '../core/errors.ts';
import { type Budget, everyOrder, type Play } from '../test/orders.ts';
import { aFile, aResumable, type ServiceWorld } from '../test/serviceWorld.ts';
import { type SessionWorld, type Situation, worldsOf } from '../test/sessionWorld.ts';

const close = (kind: 'cancel' | 'archive') => async (world: ServiceWorld) => {
  world.service[kind](world.session.id);
  await world.runJobs();
};

const ACTS = {
  reply: (world) => world.reply('first', [aFile('notes.txt')], 1),
  'another reply': (world) => world.reply('second', [aFile('more.txt')], 1),
  resume: (world) => world.service.resumeLimit(world.session.id),
  'another resume': (world) => world.service.resumeLimit(world.session.id),
  cancel: close('cancel'),
  archive: close('archive'),
} as const satisfies Record<string, (world: ServiceWorld) => Promise<unknown>>;
type ActName = keyof typeof ACTS;

const calm = (work: () => Promise<unknown>) => async (): Promise<void> => {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof ExpectedError || error instanceof StoppingError)) throw error;
  }
};

async function carryOutWaiting(world: ServiceWorld): Promise<void> {
  world.waitingActions.carryOutWaiting();
  await world.runJobs();
}

function repliesOf(world: ServiceWorld): string[] {
  const replies = world.records.events.listEvents(world.session.id, { kind: 'user_reply' });
  return replies.flatMap(({ payload_json }) => (JSON.parse(payload_json) as { files: string[] }).files);
}

function checkFiles(world: ServiceWorld): void {
  const { id } = world.session;
  const artifacts = world.records.artifacts.listArtifacts(id);
  for (const { relative_path } of artifacts) {
    expect([...world.computer.files.keys()], 'a saved attachment has its file').toContain(`${id}/${relative_path}`);
  }
  const saved = artifacts.map(({ relative_path }) => `/artifacts/${relative_path}`);
  expect(repliesOf(world).sort(), 'a reply and its attachments are saved together').toEqual(saved.sort());
}

async function tell(play: Play, own: SessionWorld, situation: Situation, names: readonly ActName[]): Promise<string> {
  const world = aResumable(situation, own, '/nowhere');
  const { podman } = own;
  podman.pause = (label, arrives) => play.pause(label, arrives);
  const running = (): string[] => podman.running(world.session.id);
  const check = (): void => {
    checkFiles(world);
    expect(running().length, 'two agents work at once').toBeLessThan(2);
    const { state, archived_at } = world.session;
    if (state === 'cancelled' || archived_at !== null) expect(running(), 'an agent outlives its session').toEqual([]);
  };
  const restart = () => {
    world.restart();
    return { 'the waiting actions': calm(() => carryOutWaiting(world)) };
  };
  const actions = Object.fromEntries(names.map((name) => [name, calm(() => ACTS[name](world))]));
  await play.run(actions, { check, restart });
  await carryOutWaiting(world);
  check();
  const { session } = world;
  const isCalm = play.trace.every((step) => !/: (refused|lost|late|gone)$|restarts/.test(step));
  if (isCalm) {
    expect(world.computer.files.size, 'a refused reply leaves no file').toBe(repliesOf(world).length);
    expect(repliesOf(world).length, 'one question takes one reply').toBeLessThan(2);
  }
  expect([session.cancelling, session.archiving], 'an accepted action is carried out').toEqual([false, false]);
  if (session.state === 'running') {
    expect(running()).toEqual([session.container_id]);
    expect(world.reading.jobs, 'a started agent is read').not.toEqual([]);
  }
  return session.archived_at === null ? session.state : `${session.state}, archived`;
}

const SETS: [Situation, ActName[], Budget, string[]][] = [
  ['waiting_input', ['reply', 'another reply'], {}, ['running']],
  ['waiting_input', ['reply', 'another reply', 'cancel'], {}, ['cancelled']],
  ['waiting_input', ['reply', 'cancel'], { faults: 1 }, ['cancelled']],
  ['waiting_input', ['reply', 'archive'], { faults: 1 }, ['cancelled, archived', 'waiting_input, archived']],
  ['waiting_input', ['reply', 'another reply'], { faults: 1 }, ['running']],
  ['waiting_input', ['reply', 'cancel'], { restarts: 1 }, ['cancelled']],
  ['paused_limit', ['resume', 'another resume', 'cancel'], {}, ['cancelled']],
  ['paused_limit', ['resume', 'cancel'], { faults: 1 }, ['cancelled']],
  ['paused_limit', ['resume', 'archive'], { faults: 1 }, ['cancelled, archived', 'paused_limit, archived']],
];

it.each(SETS)(
  'from %s, %j keep one agent, one answer and every accepted action in every order: %j',
  { timeout: 120_000 },
  async (situation, names, budget, ends) => {
    const newWorld = worldsOf();
    const reached = new Set<string>();
    await everyOrder(budget, async (play) => void reached.add(await tell(play, newWorld(situation), situation, names)));
    expect([...reached].sort()).toEqual(ends);
  },
);
