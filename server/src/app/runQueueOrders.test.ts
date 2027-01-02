import fc from 'fast-check';
import { expect, it } from 'vitest';
import { ExecutorFailedError } from '../core/errors.ts';
import { TERMINAL_STATES } from '../core/stateMachine.ts';
import { later } from '../core/time.ts';
import { MINUTE, RunWorld } from '../test/runWorld.ts';
import { idOf, NOW } from '../test/samples.ts';

const KEYS = [idOf(50), idOf(51), idOf(52), idOf(53), idOf(54)];
const keys = fc.constantFrom(...KEYS);
const actions = fc.array(
  fc.oneof(
    fc.record({ kind: fc.constant('start' as const), key: keys }),
    fc.record({ kind: fc.constant('tick' as const) }),
    fc.record({ kind: fc.constantFrom('ask', 'answer', 'pause', 'go on', 'finish', 'cancel'), key: keys }),
    fc.record({ kind: fc.constantFrom('break the next start' as const, 'podman goes' as const, 'podman comes' as const) }),
  ),
  { minLength: 3, maxLength: 14 },
);
type Action = typeof actions extends fc.Arbitrary<(infer A)[]> ? A : never;

const lastState = (world: RunWorld, key: string) => world.runs.stepSessions(key).at(-1)?.state;

const MOVES = { ask: ['running', 'waiting_input'], answer: ['waiting_input', 'running'], finish: ['running', 'completed'] } as const;

function moveSession(world: RunWorld, kind: keyof typeof MOVES | 'pause' | 'go on', key: string): void {
  if (kind === 'pause') {
    if (lastState(world, key) === 'running') world.pause(key, later(NOW, 60 * MINUTE), { overloads: 1 });
    return;
  }
  if (kind === 'go on') {
    if (lastState(world, key) === 'paused_limit') world.goOn(key);
    return;
  }
  const [from, to] = MOVES[kind];
  if (lastState(world, key) === from) world.changeStep(key, { state: to });
}

async function cancel(world: RunWorld, key: string, cancelled: Set<string>): Promise<void> {
  await world.cancel(key);
  if (world.order.includes(key) && world.runs.getRun(key).state === 'cancelled') cancelled.add(key);
}

function act(world: RunWorld, action: Action, cancelled: Set<string>): Promise<unknown> | undefined {
  switch (action.kind) {
    case 'start':
      return world.starter.start('Do it', [], action.key);
    case 'tick':
      return world.tick();
    case 'cancel':
      return cancel(world, action.key, cancelled);
    case 'break the next start':
      world.failNextStart = new ExecutorFailedError('no such mount');
      return undefined;
    case 'podman goes':
    case 'podman comes':
      world.computer.available = action.kind === 'podman comes';
      return undefined;
    default:
      moveSession(world, action.kind, action.key);
      return undefined;
  }
}

function workingAgents(world: RunWorld): number {
  const states = KEYS.map((key) => lastState(world, key));
  return states.filter(
    (state) => state !== undefined && state !== 'waiting_input' && state !== 'paused_limit' && !TERMINAL_STATES.has(state),
  ).length;
}

function watchLaunches(world: RunWorld): string[] {
  const problems: string[] = [];
  const createSession = world.sessions.createSession.bind(world.sessions);
  world.sessions.createSession = (session) => {
    const run = session.orchestrator?.run_id ?? '';
    if (world.runs.stepSessions(run).length > 0) problems.push(`${run} was started twice`);
    if (workingAgents(world) >= 3) problems.push(`${run} took a fourth place`);
    const older = world.runs.listQueuedRuns().filter(({ id }) => world.order.indexOf(id) < world.order.indexOf(run));
    if (older.length > 0) problems.push(`${run} went before an older run`);
    createSession(session);
  };
  return problems;
}

it('no order of overlapping looks, starts and answers starts a run twice, over the places or out of turn, or brings a cancelled one back', async () => {
  let launches = 0;
  await fc.assert(
    fc.asyncProperty(actions, fc.scheduler(), async (wanted, scheduler) => {
      const world = new RunWorld();
      world.providers = new Set(['claude']);
      const problems = watchLaunches(world);
      world.computer.during = (call) => scheduler.schedule(Promise.resolve(), call);
      const cancelled = new Set<string>();
      const pending: Promise<unknown>[] = [];
      const sequence = scheduler.scheduleSequence(
        wanted.map((action) => () => {
          const work = act(world, action, cancelled);
          if (work !== undefined) pending.push(work.catch(() => undefined));
          return Promise.resolve();
        }),
      );
      await scheduler.waitFor(sequence.task);
      await scheduler.waitFor(Promise.all(pending));
      world.computer.during = () => undefined;
      world.computer.available = true;
      await world.tick();
      await world.tick();
      expect(problems).toEqual([]);
      expect(world.statesOf([...cancelled]).filter((state) => state !== 'cancelled')).toEqual([]);
      if (workingAgents(world) < 3) expect(world.runs.listQueuedRuns()).toEqual([]);
      launches += world.launched.length;
    }),
  );
  expect(launches).toBeGreaterThan(20);
}, 60_000);
