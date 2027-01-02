import { describe, expect, it } from 'vitest';
import { createApi } from '../../api/app.ts';
import { inserted, sql } from '../../database/sql.ts';
import { ONE, RequestWorld, TWO } from '../../test/requestWorld.ts';
import { later } from '../../core/time.ts';
import { NOW } from '../../test/samples.ts';
import { requestAnswerRoutes } from './feature.ts';
import { SqliteRequestAnswersRepository } from './repository.ts';
import { RequestAnswers } from './requestAnswers.ts';

const MINUTE = 60;
const AT = later(NOW, 1000);

class AskedWorld extends RequestWorld {
  readonly #app = createApi({
    startId: 'this start',
    log: { info: () => undefined, warning: () => undefined, error: () => undefined },
    routes: [requestAnswerRoutes(new RequestAnswers(new SqliteRequestAnswersRepository(this.database), { now: () => AT }))],
  });

  async press(path: string, body: unknown = { commit: ONE }): Promise<{ status: number; body: unknown }> {
    const headers = { 'Content-Type': 'application/json' };
    const response = await this.#app.request(`/api/runs/${this.run.id}/${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }

  approval(): unknown {
    return this.database.get(sql`SELECT commit_sha, approved_by, approved_at, state, message FROM run_approvals`);
  }

  approved(state: string, commit = ONE): void {
    const approval = { run_id: this.run.id, commit_sha: commit, approved_by: 'owner', approved_at: NOW, state, message: 'why' };
    this.database.run(sql`DELETE FROM run_approvals`);
    this.database.run(sql`INSERT INTO run_approvals ${inserted(approval)}`);
  }

  commits(): unknown[] {
    return this.database.all(sql`SELECT checks_passed, unchecked FROM run_commits ORDER BY commit_sha`);
  }
}

async function silentWorld(): Promise<AskedWorld> {
  const world = new AskedWorld();
  world.stored.runs.recordHead(world.run.id, ONE, { handedOver: true });
  world.add(ONE);
  world.github.checks();
  await world.tick();
  await world.after(16 * MINUTE);
  expect(world.judged()).toEqual(['no_checks', 'open', null]);
  return world;
}

async function readyWorld(): Promise<AskedWorld> {
  const world = new AskedWorld();
  world.stored.runs.recordHead(world.run.id, ONE, { handedOver: true });
  world.add(ONE);
  world.github.checks('passed');
  await world.tick();
  world.setState('waiting_input');
  return world;
}

const WANTED = { commit_sha: ONE, approved_by: 'owner', approved_at: AT, state: 'wanted', message: null };
const refusal = (detail: string) => ({ status: 409, body: { detail } });
const DONE = { status: 200, body: { commit: ONE } };
const NO_MERGE = refusal(
  'This commit cannot be merged now, for example because somebody has just written a comment. Look at the run again',
);
const NO_QUESTION = refusal('The run does not ask about the checks of this commit any more');
const NOT_AGAIN = refusal('The checks of this commit cannot be started again now');
const NO_CONFLICT = refusal('The run has no conflict that waits for you now');

type Change = readonly [string, (world: AskedWorld) => unknown];
const verdict = (name: string) => (world: AskedWorld) =>
  world.set(sql`judgement_json = ${JSON.stringify({ verdict: name, conflict: false })}`);

const NOT_ASKED: readonly Change[] = [
  ['the newest commit is another one', (world) => world.set(sql`wanted_commit = ${TWO}`)],
  ['the commit is not published', (world) => world.set(sql`published_commit = ${TWO}`)],
  ['the pull request is closed', (world) => world.set(sql`state = 'closed'`)],
  ['the run is paused', (world) => world.setState('paused_limit')],
  ['the run is cancelled', (world) => world.setState('cancelled')],
  ['the checks passed', verdict('passed')],
  ['the checks failed', verdict('failed')],
  ['the checks still run', verdict('waiting')],
  ['the checks were not read', (world) => world.set(sql`judgement_json = NULL`)],
];

describe('continuing without checks', () => {
  it('counts for this commit only', async () => {
    const world = await silentWorld();
    world.stored.runs.recordHead(world.run.id, TWO, { handedOver: true });
    expect(await world.press('checks/skip', { commit: TWO })).toEqual(NO_QUESTION);
    expect(await world.press('checks/skip')).toEqual(DONE);
    expect(world.commits()).toEqual([
      { checks_passed: null, unchecked: 1 },
      { checks_passed: null, unchecked: 0 },
    ]);
  });

  it.each(['broken', 'silent', 'no_checks'])('is possible for checks that are %s, also while the run waits', async (name) => {
    const world = await silentWorld();
    verdict(name)(world);
    world.setState('waiting_input');
    world.database.run(sql`UPDATE run_commits SET checks_passed = 1`);
    expect(await world.press('checks/skip')).toEqual(DONE);
    expect(world.commits()).toEqual([{ checks_passed: null, unchecked: 1 }]);
  });

  it.each(NOT_ASKED)('is refused when %s', async (_, happens) => {
    const world = await silentWorld();
    happens(world);
    world.approved('refused');
    expect(await world.press('checks/skip')).toEqual(NO_QUESTION);
    expect(world.commits()).toEqual([{ checks_passed: null, unchecked: 0 }]);
    expect(world.approval()).toMatchObject({ state: 'refused' });
  });
});

describe('starting the checks again', () => {
  it('is saved for the next look', async () => {
    const world = await silentWorld();
    expect(await world.press('checks/again')).toEqual(DONE);
    expect(world.recheck()[0]).toBe('wanted');
    await world.after(1);
    expect(world.github.reruns).toEqual([ONE]);
  });

  it('is possible while the run waits with broken checks', async () => {
    const world = await silentWorld();
    verdict('broken')(world);
    world.setState('waiting_input');
    expect(await world.press('checks/again')).toEqual(DONE);
    expect(world.recheck()[0]).toBe('wanted');
  });

  it('keeps a reopening that is on its way', async () => {
    const world = await silentWorld();
    world.set(sql`recheck = 'reopening'`);
    expect(await world.press('checks/again')).toEqual(DONE);
    expect(world.recheck()[0]).toBe('reopening');
  });

  it.each([
    ...NOT_ASKED,
    ...(['wanted', 'sending'] as const).map((state) => [`a merge is ${state}`, (world: AskedWorld) => world.approved(state)] as const),
  ])('is refused when %s', async (_, happens) => {
    const world = await silentWorld();
    happens(world);
    expect(await world.press('checks/again')).toEqual(NOT_AGAIN);
    expect(world.recheck()[0]).toBeNull();
  });
});

it.each(['checks/skip', 'checks/again'])('%s takes a refused merge back, and no other approval', async (path) => {
  const world = await silentWorld();
  world.approved('refused');
  expect(await world.press(path)).toEqual(DONE);
  expect(world.approval()).toBeUndefined();
  world.set(sql`recheck = NULL`);
  world.approved('merged');
  expect(await world.press(path)).toEqual(DONE);
  expect(world.approval()).toMatchObject({ state: 'merged' });
});

describe('approve and merge', () => {
  it('saves the approval, and a second press keeps it', async () => {
    const world = await readyWorld();
    expect(await world.press('merge', { commit: TWO })).toEqual(NO_MERGE);
    expect(world.approval()).toBeUndefined();
    expect(await world.press('merge')).toEqual(DONE);
    expect(await world.press('merge')).toEqual(DONE);
    expect(world.approval()).toEqual(WANTED);
  });

  it('also merges a commit whose checks the owner skipped', async () => {
    const world = await readyWorld();
    world.database.run(sql`UPDATE run_commits SET checks_passed = NULL, unchecked = 1`);
    expect(await world.press('merge')).toEqual(DONE);
  });

  it.each([
    ['refused', ONE, 'wanted'],
    ['sending', ONE, 'sending'],
    ['sending', TWO, 'wanted'],
  ])('after an approval that is %s for %s it is %3$s', async (state, commit, expected) => {
    const world = await readyWorld();
    world.approved(state, commit);
    expect(await world.press('merge')).toEqual(DONE);
    expect(world.approval()).toEqual({ ...WANTED, state: expected });
  });

  it.each<Change>([
    ['a newer commit waits', (world) => world.set(sql`wanted_commit = ${TWO}`)],
    ['the commit is not published', (world) => world.set(sql`published_commit = ${TWO}`)],
    ['the pull request is closed', (world) => world.set(sql`state = 'closed'`)],
    ['the checks start again', (world) => world.set(sql`recheck = 'wanted'`)],
    ['a conflict is being fixed', (world) => world.set(sql`conflict_fix = 'wanted'`)],
    ['the agent works', (world) => world.setState('running')],
    ['the checks did not pass', (world) => world.database.run(sql`UPDATE run_commits SET checks_passed = 0`)],
    ['the checks have no answer', (world) => world.database.run(sql`UPDATE run_commits SET checks_passed = NULL`)],
    ['there is a conflict', (world) => world.set(sql`judgement_json = ${JSON.stringify({ verdict: 'passed', conflict: true })}`)],
    ['the checks were not read', (world) => world.set(sql`judgement_json = NULL`)],
    ['there is a new comment', (world) => world.comment('owner: why?')],
    ['the agent was just told a comment', (world) => (world.comment('owner: why?'), world.comments.tell(world.run.id))],
  ])('is refused when %s', async (_, happens) => {
    const world = await readyWorld();
    happens(world);
    expect(await world.press('merge')).toEqual(NO_MERGE);
    expect(world.approval()).toBeUndefined();
  });

  it('takes a commit that passed earlier, also when its checks are broken now', async () => {
    const world = await readyWorld();
    verdict('broken')(world);
    expect(await world.press('merge')).toEqual(DONE);
    expect(world.approval()).toEqual(WANTED);
  });

  it('a comment that the agent already has is no reason to refuse', async () => {
    const world = await readyWorld();
    world.comment('owner: why?');
    world.comments.tell(world.run.id);
    world.comments.sent(world.run.id);
    expect(await world.press('merge')).toEqual(DONE);
  });
});

describe('fixing a conflict', () => {
  const conflictedWorld = async (): Promise<AskedWorld> => {
    const world = await readyWorld();
    world.set(sql`judgement_json = ${JSON.stringify({ verdict: 'passed', conflict: true })}`);
    return world;
  };

  it('is saved once, and a conflict that is ready stays ready', async () => {
    const world = await conflictedWorld();
    expect(await world.press('conflict/fix', { commit: TWO })).toEqual(NO_CONFLICT);
    expect(await world.press('conflict/fix')).toEqual(DONE);
    expect(world.recheck()[2]).toBe('wanted');
    world.set(sql`conflict_fix = 'ready'`);
    expect(await world.press('conflict/fix')).toEqual(DONE);
    expect(world.recheck()[2]).toBe('ready');
  });

  it.each<Change>([
    ['there is no conflict', verdict('passed')],
    ['the pull request is closed', (world) => world.set(sql`state = 'closed'`)],
    ['the agent works', (world) => world.setState('running')],
  ])('is refused when %s', async (_, happens) => {
    const world = await conflictedWorld();
    happens(world);
    expect(await world.press('conflict/fix')).toEqual(NO_CONFLICT);
    expect(world.recheck()[2]).toBeNull();
  });
});

it.each([{}, { commit: 'a'.repeat(39) }, { commit: 'A'.repeat(40) }, { commit: ONE, also: 1 }])(
  'a request with %j is invalid',
  async (body) => {
    const world = await readyWorld();
    for (const path of ['checks/skip', 'checks/again', 'merge', 'conflict/fix']) {
      expect((await world.press(path, body)).status).toBe(422);
    }
  },
);
