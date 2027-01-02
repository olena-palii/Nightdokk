import { expect } from 'vitest';
import { ExpectedError } from '../core/errors.ts';
import { isClosing, type Session } from '../core/session.ts';
import { type Budget, everyOrder, type Play } from './orders.ts';
import { type SessionWorld, type Situation, worldsOf } from './sessionWorld.ts';
import { stoppedBy, whileRunning } from '../app/stops.ts';

type Act = (world: SessionWorld) => Promise<unknown>;

const launch: Act = async (world) => {
  try {
    await world.launch();
  } catch (error) {
    if (world.session.state !== 'provisioning') throw error;
    await world.launches.failStart(world.session.id, String(error));
  }
};

const cleanUp: Act = (world) =>
  world.stops.changeContainers(world.session.id, async (session) => {
    const needed = session.state === 'running' ? session.container_id : null;
    const left = await world.containers.ofSession(session);
    if (left.some(({ id }) => id !== needed)) await stopOthers(world, session, needed);
  });

async function stopOthers(world: SessionWorld, session: Session, needed: string | null): Promise<void> {
  if (needed === null) return world.containers.stopAll(session);
  const { containers } = world.podman.executors().of(session.node_id);
  for (const { id, running, started } of await world.containers.ofSession(session)) {
    if (id === needed) continue;
    if (!started) await containers.discard(id);
    else if (running) await world.containers.stop(session, id);
  }
}

const ACTS = {
  cancel: (world) => world.cancel(),
  'another cancel': (world) => world.cancel(),
  archive: (world) => world.archive(),
  question: (world) => world.report('waiting_input'),
  'finished answer': (world) => world.report('completed'),
  stall: (world) =>
    world.stops.end(
      world.session.id,
      stoppedBy('stalled'),
      whileRunning(() => true),
    ),
  'next try': (world) => world.stops.carryOut(world.session.id),
  cleanup: cleanUp,
  launch,
  'another launch': launch,
} as const satisfies Record<string, Act>;
export type ActName = keyof typeof ACTS;
export type Pair = [Situation, ActName, ActName];

export const pairsOf = (before: Situation, names: readonly ActName[]): Pair[] =>
  names.flatMap((first, index) => names.slice(index + 1).map((second): Pair => [before, first, second]));

const LEAVES_ONE = /^(create|discard).*: (refused|lost|late|gone|cut off|done but refused)$/;

const isOver = ({ state, archived_at }: Session): boolean => state === 'cancelled' || archived_at !== null;

class Rules {
  readonly #world: SessionWorld;
  #wasCancelAccepted = false;
  #wasArchiveAccepted = false;
  #wasEndSaved = false;
  #wasStartSentLate = false;

  constructor(world: SessionWorld) {
    this.#world = world;
  }

  atEveryStep(): void {
    const session = this.#world.stored();
    this.#wasCancelAccepted ||= session.cancelling;
    this.#wasArchiveAccepted ||= session.archiving;
    this.#wasEndSaved ||= session.ending;
    const { podman } = this.#world;
    const running = podman.running(session.id);
    expect(this.#wasStartSentLate, 'no start is sent after a cancel is saved').toBe(false);
    expect(Math.max(0, ...podman.starts.values()), 'a container is started once').toBeLessThan(2);
    expect(running.length, 'two agents work at once').toBeLessThan(2);
    if (isOver(session)) expect(running, 'an agent runs after the session is over').toEqual([]);
  }

  atACall(label: string): void {
    this.#wasStartSentLate ||= label.startsWith('start ') && isClosing(this.#world.stored());
  }

  beforeTheCleanup(names: readonly ActName[], trace: readonly string[]): void {
    if (trace.some((step) => step.startsWith('Nightdokk restarts'))) return;
    const session = this.#world.stored();
    if (names.includes('launch')) expect(session.state, 'a failed start is saved').not.toBe('provisioning');
    if (trace.some((step) => LEAVES_ONE.test(step))) return;
    const needed = session.state === 'running' ? session.container_id : null;
    const left = [...this.#world.podman.all.values()].filter((each) => each.session === session.id && each.id !== needed);
    expect(
      left.filter(({ running, started }) => running || !started),
      'nothing is left to the cleanup',
    ).toEqual([]);
  }

  inTheEnd(before: Situation, wasRefused: boolean): void {
    const session = this.#world.stored();
    if (!wasRefused) expect(session.stop === null && session.state === 'failed', 'a lost answer fails no session').toBe(false);
    const running = this.#world.podman.running(session.id);
    expect(this.#world.stops.waitingSessions(), 'an action waits for ever').not.toContain(session.id);
    expect(running, 'only the agent of a running session works').toEqual(session.state === 'running' ? [session.container_id] : []);
    const neverStarted = [...this.#world.podman.all.values()].filter((each) => each.session === session.id && !each.started);
    expect(neverStarted, 'no container is left that never started').toEqual([]);
    if (this.#wasArchiveAccepted) expect(session.archived_at, 'an accepted archive is carried out').not.toBeNull();
    else if (this.#wasCancelAccepted) expect(session.state, 'an accepted cancel wins').toBe('cancelled');
    else if (this.#wasEndSaved) expect(session.state, 'a saved end is shown').not.toBe(before);
  }
}

const suppressed = (act: Act, world: SessionWorld) => async (): Promise<void> => {
  try {
    await act(world);
  } catch (error) {
    if (!(error instanceof ExpectedError)) throw error;
  }
};

async function tell(play: Play, world: SessionWorld, names: readonly ActName[], before: Situation): Promise<void> {
  const rules = new Rules(world);
  world.podman.pause = (label, arrives) => {
    rules.atACall(label);
    return play.pause(label, arrives);
  };
  const actions = Object.fromEntries(names.map((name) => [name, suppressed(ACTS[name], world)]));
  const restart = () => {
    world.restart();
    rules.atEveryStep();
    return { 'first try after the restart': suppressed(ACTS['next try'], world) };
  };
  await play.run(actions, { check: () => rules.atEveryStep(), restart });
  await world.stops.carryOut(world.session.id);
  rules.beforeTheCleanup(names, play.trace);
  await cleanUp(world);
  rules.atEveryStep();
  rules.inTheEnd(
    before,
    play.trace.some((step) => step.endsWith('refused')),
  );
}

export const everyOrderOf = (before: Situation, names: readonly ActName[], budget: Budget): Promise<number> => {
  const newWorld = worldsOf();
  return everyOrder(budget, (play) => tell(play, newWorld(before), names, before));
};
