import fc from 'fast-check';
import { expect, it } from 'vitest';
import { ExecutorFailedError } from '../core/errors.ts';
import { create } from '../core/model.ts';
import { RunProfile } from '../core/runProfile.ts';
import { TERMINAL_STATES } from '../core/stateMachine.ts';
import { MovingWorld } from '../test/movingWorld.ts';
import { WORK } from '../test/runWorld.ts';
import { ID, idOf } from '../test/samples.ts';

const GATED = create(RunProfile, { ...WORK, needs_approval: true });
const KEYS = [idOf(50), idOf(51)];
const CALM = ['tick', 'pass', 'podman goes', 'podman comes', 'break the next start', 'break the next save'] as const;
const OF_A_RUN = ['finish', 'finish silently', 'fail', 'lose the conversation', 'approve', 'cancel', 'stop the session'] as const;
const ROUNDS = ['a round fails', 'a silent round fails', 'a round passes'] as const;
const actions = fc.array(
  fc.oneof(
    { weight: 6, arbitrary: fc.record({ kind: fc.constantFrom(...ROUNDS), key: fc.constantFrom(...KEYS) }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constantFrom('tick' as const, 'fail the checks' as const), key: fc.constant('') }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constantFrom(...CALM), key: fc.constant('') }) },
    { weight: 4, arbitrary: fc.record({ kind: fc.constantFrom(...OF_A_RUN), key: fc.constantFrom(...KEYS) }) },
  ),
  { minLength: 5, maxLength: 16 },
);
type Action = typeof actions extends fc.Arbitrary<(infer A)[]> ? A : never;

class Story {
  readonly world = new MovingWorld();
  readonly rounds = new Map<string, number>();
  readonly over = new Map<string, string>();
  readonly problems: string[] = [];
  approvals = 0;
  #commits = 0;

  constructor() {
    const { runs } = this.world;
    const updateRun = runs.updateRun.bind(runs);
    runs.updateRun = (run) => {
      const before = this.over.get(run.id);
      if (before !== undefined) this.problems.push(`${before} became ${run.state}`);
      updateRun(run);
      if (run.state === 'completed' || run.state === 'cancelled') this.over.set(run.id, run.state);
    };
  }

  #breakTheNextSave(): void {
    const { runs } = this.world;
    const addReturn = runs.addReturn.bind(runs);
    runs.addReturn = (returned) => {
      runs.addReturn = addReturn;
      addReturn(returned);
      throw new Error('disk I/O error');
    };
  }

  #endSession(kind: Action['kind'], key: string): void {
    if (this.world.runs.stepSessions(key).at(-1)?.state !== 'running') return;
    if (kind === 'stop the session') {
      this.world.changeStep(key, { state: 'cancelled' });
      this.world.containers.splice(this.world.containers.indexOf(this.world.step(key).id), 1);
      return;
    }
    const isLost = kind === 'lose the conversation';
    const state = kind === 'fail' || isLost ? 'failed' : 'completed';
    if (state === 'completed') this.rounds.set(key, (this.rounds.get(key) ?? 0) + 1);
    this.#commits += 1;
    const commit = String(this.#commits).padStart(40, '0');
    this.world.end(key, { state, isLost, commit, conversation: kind === 'finish silently' ? null : 'provider-id' });
  }

  async #approve(key: string): Promise<void> {
    const shown = this.world.runs.stepSessions(key).at(-1)?.id ?? ID;
    await this.world.decisions.approve(key, shown);
    this.approvals += 1;
  }

  async #round(kind: (typeof ROUNDS)[number], key: string): Promise<void> {
    this.#endSession(kind === 'a silent round fails' ? 'finish silently' : 'finish', key);
    await this.world.tick();
    this.world.judge(kind === 'a round passes');
    await this.world.tick();
    if (kind === 'a round passes') await this.#approve(key);
  }

  act({ kind, key }: Action): Promise<unknown> | undefined {
    if (kind === 'a round fails' || kind === 'a silent round fails' || kind === 'a round passes') return this.#round(kind, key);
    if (kind === 'tick') return this.world.tick();
    if (kind === 'approve') return this.#approve(key);
    if (kind === 'cancel') return this.world.cancel(key);
    this.#change(kind, key);
    return undefined;
  }

  #change(kind: Action['kind'], key: string): void {
    const { world } = this;
    switch (kind) {
      case 'pass':
      case 'fail the checks':
        world.judge(kind === 'pass');
        return;
      case 'podman goes':
      case 'podman comes':
        world.computer.available = kind === 'podman comes';
        return;
      case 'break the next start':
        world.failNextStart = new ExecutorFailedError('no such mount');
        return;
      case 'break the next save':
        this.#breakTheNextSave();
        return;
      default:
        this.#endSession(kind, key);
    }
  }

  look(): void {
    const { world, problems } = this;
    for (const key of KEYS) {
      const steps = world.runs.stepSessions(key);
      const working = steps.filter(({ state }) => !TERMINAL_STATES.has(state));
      if (working.length > 1) problems.push('two agents of a run work at the same time');
      const ids = new Set(steps.map(({ id }) => id));
      if (world.containers.filter((id) => ids.has(id)).length > 1) problems.push('two containers of a run work');
      if (this.over.has(key) && working.length > 0) problems.push('an agent works for a run that is over');
      const returns = world.runs.listReturns(key);
      if (returns.length > (this.rounds.get(key) ?? 0)) problems.push('a return is counted that no round caused');
      if (steps.filter((each) => each.recovery.conversation_lost).length > returns.length + 1)
        problems.push('a lost agent was replaced twice');
    }
  }
}

it('no order of looks, decisions, ends and failures gives a run two agents, a wrong count of returns or a life after its end', async () => {
  const seen = { continued: 0, launched: 0, approvals: 0, cancelled: 0 };
  await fc.assert(
    fc.asyncProperty(actions, fc.scheduler(), async (wanted, scheduler) => {
      const story = new Story();
      const { world } = story;
      for (const key of KEYS) await world.queue.start(GATED, { node_id: ID, project_id: ID, key, tags: [] });
      world.computer.during = (call) => {
        story.look();
        return scheduler.schedule(Promise.resolve(), call);
      };
      const pending: Promise<unknown>[] = [];
      const sequence = scheduler.scheduleSequence(
        wanted.map((action) => () => {
          const work = story.act(action);
          if (work !== undefined) pending.push(work.catch(() => undefined));
          story.look();
          return Promise.resolve();
        }),
      );
      await scheduler.waitFor(sequence.task);
      await scheduler.waitFor(Promise.all(pending));
      world.computer.during = () => undefined;
      world.computer.available = true;
      await world.tick();
      story.look();
      expect(story.problems).toEqual([]);
      seen.continued += world.continued.length;
      seen.launched += world.launched.length - KEYS.length;
      seen.approvals += story.approvals;
      seen.cancelled += [...story.over.values()].filter((state) => state === 'cancelled').length;
    }),
  );
  expect(Object.entries(seen).filter(([, count]) => count < 5)).toEqual([]);
}, 60_000);
