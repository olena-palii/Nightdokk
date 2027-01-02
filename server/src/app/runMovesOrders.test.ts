import fc from 'fast-check';
import { expect, it } from 'vitest';
import { ExecutorFailedError, ExpectedError, InvalidTransitionError } from '../core/errors.ts';
import { create } from '../core/model.ts';
import type { PullRequestFacts } from '../core/pullRequests.ts';
import { RunProfile } from '../core/runProfile.ts';
import { TERMINAL_STATES } from '../core/stateMachine.ts';
import { MovingWorld } from '../test/movingWorld.ts';
import { WORK } from '../test/runWorld.ts';
import { ID, idOf } from '../test/samples.ts';

const GATED = create(RunProfile, { ...WORK, needs_approval: true });
const KEYS = [idOf(50), idOf(51)];
const REQUEST = { wanted: null, has_work: true, has_conflict: false, may_fix_conflict: true, has_comments: false, is_merging: false };
const REQUESTS: Readonly<Record<string, PullRequestFacts | null>> = {
  'no pull request': null,
  'an open pull request': { ...REQUEST, state: 'open' },
  'a conflict': { ...REQUEST, state: 'open', has_conflict: true },
  comments: { ...REQUEST, state: 'open', has_comments: true },
  'a merge': { ...REQUEST, state: 'merged' },
  'a closed pull request': { ...REQUEST, state: 'closed' },
};
const DISK_ERROR = 'disk I/O error';
const CALM = ['tick', 'pass', 'podman goes', 'podman comes', 'break the next start', 'break the next save'] as const;
const GITHUB_ROUNDS = ['comments', 'a conflict'] as const;
const OF_A_RUN = ['finish', 'finish silently', 'fail', 'lose the conversation', 'approve', 'cancel', 'stop the session'] as const;
const ROUNDS = ['a round fails', 'a silent round fails', 'a round passes'] as const;
const actions = fc.array(
  fc.oneof(
    { weight: 6, arbitrary: fc.record({ kind: fc.constantFrom(...ROUNDS), key: fc.constantFrom(...KEYS) }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constantFrom('tick' as const, 'fail the checks' as const), key: fc.constant('') }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constantFrom(...CALM), key: fc.constant('') }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constantFrom(...GITHUB_ROUNDS), key: fc.constantFrom(...KEYS) }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant('a round passes' as const), key: fc.constantFrom(...KEYS) }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant('github' as const), key: fc.constantFrom(...Object.keys(REQUESTS)) }) },
    { weight: 4, arbitrary: fc.record({ kind: fc.constantFrom(...OF_A_RUN), key: fc.constantFrom(...KEYS) }) },
  ),
  { minLength: 5, maxLength: 16 },
);
type Action = typeof actions extends fc.Arbitrary<(infer A)[]> ? A : never;

class Story {
  readonly world = new MovingWorld();
  readonly rounds = new Map<string, number>();
  readonly over = new Map<string, string>();
  readonly ended = new Set<string>();
  readonly counted = new Map<string, number>();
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
      throw new Error(DISK_ERROR);
    };
  }

  #endSession(kind: Action['kind'], key: string): void {
    if (this.world.runs.stepSessions(key).at(-1)?.state !== 'running') return;
    if (kind === 'stop the session') {
      this.world.changeStep(key, { state: 'cancelled' });
      this.world.containers.splice(this.world.containers.indexOf(this.world.step(key).id), 1);
      return;
    }
    this.ended.add(key);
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

  async #githubRound(kind: (typeof GITHUB_ROUNDS)[number], key: string): Promise<void> {
    this.world.request = REQUESTS[kind] ?? null;
    this.#endSession('finish', key);
    await this.world.tick();
    await this.world.tick();
    this.world.request = null;
  }

  noteError(error: unknown): void {
    const isRefused = error instanceof ExpectedError && !(error instanceof InvalidTransitionError);
    if (isRefused || (error instanceof Error && error.message === DISK_ERROR)) return;
    this.problems.push(`unexpected: ${String(error)}`);
  }

  act({ kind, key }: Action): Promise<unknown> | undefined {
    this.look();
    if (kind === 'a round fails' || kind === 'a silent round fails' || kind === 'a round passes') return this.#round(kind, key);
    if (kind === 'comments' || kind === 'a conflict') return this.#githubRound(kind, key);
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
      case 'github':
        world.request = REQUESTS[key] ?? null;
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

  #countReturns(key: string, count: number): void {
    const before = this.counted.get(key) ?? 0;
    if (count === before) return;
    if (count !== before + 1 || !this.ended.delete(key)) this.problems.push('one end of an agent was counted more than once');
    this.counted.set(key, count);
  }

  async settle(): Promise<void> {
    const { world, problems } = this;
    world.computer.during = () => undefined;
    world.computer.available = true;
    world.request = null;
    for (let look = 0; look < 4; look += 1) {
      await world.tick();
      world.judge(true);
      this.look();
    }
    for (const key of KEYS) {
      const { state } = world.runs.getRun(key);
      const last = world.runs.stepSessions(key).at(-1)?.state;
      const isStuck = state === 'queued' || (state === 'running' && (last === undefined || TERMINAL_STATES.has(last)));
      if (isStuck) problems.push(`a run is stuck as ${state} with an agent that is ${last ?? 'missing'}`);
    }
    for (const { error } of world.errors) this.noteError(error);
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
      this.#countReturns(key, returns.length);
      if (returns.length > (this.rounds.get(key) ?? 0)) problems.push('a return is counted that no round caused');
      if (steps.filter((each) => each.recovery.conversation_lost).length > returns.length + 1)
        problems.push('a lost agent was replaced twice');
    }
  }
}

it('no order of looks, decisions, ends and failures gives a run two agents, a wrong count of returns or a life after its end', async () => {
  const seen = { continued: 0, launched: 0, published: 0, comments: 0, conflicts: 0, approvals: 0, cancelled: 0 };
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
          if (work !== undefined) pending.push(work.catch((error: unknown) => story.noteError(error)));
          story.look();
          return Promise.resolve();
        }),
      );
      await scheduler.waitFor(sequence.task);
      await scheduler.waitFor(Promise.all(pending));
      await story.settle();
      expect(story.problems).toEqual([]);
      seen.continued += world.continued.length;
      seen.launched += world.launched.length - KEYS.length;
      const sources = KEYS.flatMap((key) => world.runs.listReturns(key)).map(({ source }) => source);
      seen.comments += sources.filter((source) => source === 'comments').length;
      seen.conflicts += sources.filter((source) => source === 'conflict').length;
      seen.published += world.published.length;
      seen.approvals += story.approvals;
      seen.cancelled += [...story.over.values()].filter((state) => state === 'cancelled').length;
    }),
  );
  expect(Object.entries(seen).filter(([, count]) => count === 0)).toEqual([]);
}, 60_000);
