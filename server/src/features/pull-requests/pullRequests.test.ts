import { describe, expect, it } from 'vitest';
import { VcsError } from '../../core/errors.ts';
import { inserted, sql } from '../../database/sql.ts';
import { BRANCH, ONE, RequestWorld, THREE, TWO } from '../../test/requestWorld.ts';
import { NOW } from '../../test/samples.ts';
import { noPullRequests } from './pullRequests.ts';

const MINUTE = 60;

describe('publishing', () => {
  it('a handed over commit gets one pull request and the next one goes into it', async () => {
    const world = new RequestWorld();
    world.add(ONE);
    await world.tick();
    expect(world.row()).toEqual([ONE, 7, 'open', null]);
    world.add(TWO);
    await world.after(2 * MINUTE);
    expect(world.row()).toEqual([TWO, 7, 'open', null]);
    expect(world.git.branches).toEqual(new Map([[BRANCH, TWO]]));
    expect(world.github.states()).toEqual(['open']);
    expect(world.github.texts).toMatchObject([{ branch: BRANCH, title: 'feat(runs): open pull requests', base: 'main' }]);
    await world.after(2 * MINUTE);
    expect(world.git.pushes).toHaveLength(2);
    const project = { id: world.run.project_id, folder: 'copy' };
    expect(world.git.pushes[0]).toEqual({ project, url: 'https://github.com/someone/project.git', branch: BRANCH, commit: ONE });
  });

  it.each(['open', 'close'])('a lost answer and a restart do not open a second pull request', async (call) => {
    const world = new RequestWorld();
    world.github.losesAnswerOnce(call);
    world.add(ONE);
    await world.tick();
    world.restart();
    await world.after(2 * MINUTE);
    expect(world.github.states()).toEqual(['open']);
    world.setState('cancelled');
    await world.tick();
    world.restart();
    await world.after(2 * MINUTE);
    expect(world.github.states()).toEqual(['closed']);
    expect(world.row()).toEqual([ONE, 7, 'closed', null]);
  });

  it('a run cancelled before its result was saved still closes it', async () => {
    const world = new RequestWorld();
    world.github.after = (call) => {
      if (call === 'open') world.setState('cancelled');
    };
    world.add(ONE);
    await world.tick();
    await world.tick();
    expect(world.github.states()).toEqual(['closed']);
  });

  it('a cancelled run without a pull request opens none', async () => {
    const world = new RequestWorld();
    world.add(ONE);
    world.setState('cancelled');
    await world.tick();
    expect(world.row()).toEqual([null, null, 'none', null]);
    expect(world.git.pushes).toEqual([]);
  });

  it.each(['closed', 'merged'] as const)('a pull request that ended on github gets no push and no successor', async (ended) => {
    const world = new RequestWorld();
    world.add(ONE);
    await world.tick();
    world.github.end(7, ended);
    world.add(TWO);
    await world.after(2 * MINUTE);
    expect(world.row()).toEqual([ONE, 7, ended, null]);
    expect(world.git.branches).toEqual(new Map([[BRANCH, ONE]]));
    expect(world.github.states()).toEqual([ended]);
  });

  it('a commit that is added during the push of another one is published next', async () => {
    const world = new RequestWorld();
    world.add(ONE);
    await world.tick();
    world.add(TWO);
    world.git.before = () => {
      world.git.before = () => undefined;
      world.add(THREE);
    };
    await world.requests.looks.tick(world.stopped.signal);
    expect(world.row()).toEqual([TWO, 7, 'open', null]);
    await world.requests.looks.tick(world.stopped.signal);
    expect(world.row()).toEqual([THREE, 7, 'open', null]);
    expect(world.git.branches).toEqual(new Map([[BRANCH, THREE]]));
  });

  it('a pull request that is merged just before its close stays merged', async () => {
    const world = new RequestWorld();
    world.add(ONE);
    await world.tick();
    world.setState('cancelled');
    world.github.before = (call) => {
      if (call === 'close') world.github.end(7, 'merged');
    };
    await world.tick();
    expect(world.row()).toEqual([ONE, 7, 'merged', null]);
  });

  it('a run cancelled during the look or the push opens no pull request', async () => {
    const world = new RequestWorld();
    world.github.before = (call) => {
      if (call === 'find') world.setState('cancelled');
    };
    world.add(ONE);
    await world.tick();
    expect(world.git.pushes).toEqual([]);

    world.setState('running');
    world.github.works();
    world.git.before = () => world.setState('cancelled');
    await world.after(2 * MINUTE);
    expect(world.git.pushes).toHaveLength(1);
    expect(world.github.states()).toEqual([]);
  });
});

describe('what does not work', () => {
  it('a problem is shown and tried again after a minute', async () => {
    const world = new RequestWorld();
    world.git.problem = 'signed_out';
    world.add(ONE);
    await world.tick();
    expect(world.row()).toEqual([null, null, null, 'signed_out']);
    world.git.problem = null;
    await world.after(MINUTE - 1);
    expect(world.row()).toEqual([null, null, null, 'signed_out']);
    await world.after(1);
    expect(world.row()).toEqual([ONE, 7, 'open', null]);
  });

  it('a branch with a foreign commit and a project elsewhere say so', async () => {
    const world = new RequestWorld();
    world.git.hasForeignCommit = true;
    world.add(ONE);
    await world.tick();
    expect(world.row()).toEqual([null, null, null, 'branch_moved']);
    expect(world.github.states()).toEqual([]);
    world.remoteUrl = () => Promise.resolve(null);
    await world.after(2 * MINUTE);
    expect(world.row()).toEqual([null, null, null, 'no_github']);
  });

  it('a stop of Nightdokk is no problem of the run', async () => {
    const world = new RequestWorld();
    world.github.failsAt('unreachable', 'find');
    const fails = world.github.before;
    world.github.before = (call) => {
      world.stopped.abort();
      fails(call);
    };
    world.add(ONE);
    await world.tick();
    expect(world.row()).toEqual([null, null, null, null]);
    expect(world.errors).toEqual([]);
  });

  it('a project folder that cannot be read is a problem of the run', async () => {
    const world = new RequestWorld();
    world.remoteUrl = () => Promise.reject(new VcsError('the folder is gone'));
    world.add(ONE);
    await world.tick();
    expect(world.row()).toEqual([null, null, null, 'local_git']);
  });

  it('any other error is written into the log and tried again after a minute', async () => {
    const world = new RequestWorld();
    const broken = new Error('broken');
    world.remoteUrl = () => Promise.reject(broken);
    world.add(ONE);
    await world.tick();
    await world.tick();
    expect(world.errors).toEqual([[`The pull request of run ${world.run.id} was not changed`, broken]]);
    expect(world.row()).toEqual([null, null, null, null]);
    await world.after(MINUTE);
    expect(world.errors).toHaveLength(2);
  });

  it.each(['running', 'cancelled'] as const)('a pull request in another repository is not forgotten', async (state) => {
    const world = new RequestWorld();
    world.add(ONE);
    await world.tick();
    world.github.requests.clear();
    world.add(TWO);
    world.setState(state);
    await world.after(2 * MINUTE);
    expect(world.row()).toEqual([ONE, 7, 'open', 'elsewhere']);
    expect(world.github.states()).toEqual([]);
    expect(world.git.pushes).toHaveLength(1);
  });
});

function copiedWorld(): RequestWorld {
  const world = new RequestWorld();
  world.database.run(sql`INSERT INTO run_copies ${inserted({ run_id: world.run.id, fetched_at: NOW })}`);
  return world;
}

async function conflictedWorld(): Promise<RequestWorld> {
  const world = copiedWorld();
  world.github.checks('passed');
  world.github.reading = { ...world.github.reading, has_conflict: true };
  world.add(ONE);
  await world.tick();
  return world;
}

function approve(world: RequestWorld, state: string): void {
  const approval = { run_id: world.run.id, commit_sha: ONE, approved_by: 'owner', approved_at: NOW, state };
  world.database.run(sql`INSERT INTO run_approvals ${inserted(approval)}`);
}

const approvals = ({ database }: RequestWorld) => database.all(sql`SELECT state FROM run_approvals`).map(({ state }) => state);

describe('what a run asks about its pull request', () => {
  it('a run without a copy of the project has none', async () => {
    const world = new RequestWorld();
    expect(await world.requests.facts(world.run, ONE)).toBeNull();
    expect(await world.requests.remarks(world.run, 'session')).toEqual([]);
  });

  it('Git is asked for work only until a commit is published', async () => {
    const world = copiedWorld();
    const facts = { state: null, wanted: null, has_conflict: false, may_fix_conflict: false, has_comments: false, is_merging: false };
    expect(await world.requests.facts(world.run, null)).toEqual({ ...facts, has_work: false });
    expect(world.git.asked).toEqual([]);
    expect(await world.requests.facts(world.run, ONE)).toEqual({ ...facts, has_work: true });
    expect(world.git.asked).toEqual([[{ id: world.run.project_id, folder: 'copy' }, ONE, 'main']]);
    world.add(ONE);
    await world.tick();
    expect(await world.requests.facts(world.run, TWO)).toEqual({ ...facts, state: 'open', wanted: ONE, has_work: true });
    expect(world.git.asked).toHaveLength(1);
  });

  it('a run without work has none, unless a commit was added while Git was asked', async () => {
    const world = copiedWorld();
    world.git.knowsWork = false;
    expect(await world.requests.facts(world.run, ONE)).toMatchObject({ wanted: null, has_work: false });
    world.git.whileAsked = () => world.add(ONE);
    expect(await world.requests.facts(world.run, ONE)).toMatchObject({ wanted: ONE, has_work: true });
  });

  it('a cancelled run without a pull request has no state', async () => {
    const world = copiedWorld();
    world.add(ONE);
    world.setState('cancelled');
    await world.tick();
    expect(await world.requests.facts(world.run, ONE)).toMatchObject({ state: null, wanted: ONE });
  });

  it('a conflict counts for the newest commit, and the agent gets the newest base and the comments', async () => {
    const world = await conflictedWorld();
    world.told.push({ key: 1, place: null, text: 'owner: why?' });
    expect(await world.requests.facts(world.run, ONE)).toMatchObject({ has_conflict: true, has_comments: true });
    expect(await world.requests.facts(world.run, TWO)).toMatchObject({ has_conflict: false });
    const name = `newest-base-${ONE.slice(0, 12)}.bundle`;
    const [conflict, comments] = await world.requests.remarks(world.run, 'session');
    expect(conflict).toContain(`git fetch /artifacts/${name} `);
    expect(comments).toContain('owner: why?');
    expect(world.git.bundles).toEqual([{ project: world.run.project_id, base: 'main', known: ONE, session: 'session', name }]);
    world.git.isNewer = false;
    expect((await world.requests.remarks(world.run, 'session'))[0]).toContain('already contains the newest main');
  });

  it('a run that is sent back forgets the conflict, the comments and the approval', async () => {
    const world = await conflictedWorld();
    world.told.push({ key: 1, place: null, text: 'owner: why?' });
    world.set(sql`conflict_fix = 'ready'`);
    approve(world, 'refused');
    expect(await world.requests.facts(world.run, ONE)).toMatchObject({ may_fix_conflict: true });
    world.requests.sentBack(world.run.id);
    expect(await world.requests.facts(world.run, ONE)).toMatchObject({ may_fix_conflict: false, has_comments: false });
    expect(approvals(world)).toEqual([]);
  });

  it('a merge stops until it is on its way to GitHub', async () => {
    const world = copiedWorld();
    world.add(ONE);
    await world.tick();
    approve(world, 'wanted');
    world.requests.stopMerge(world.run.id);
    expect(approvals(world)).toEqual([]);
    approve(world, 'sending');
    expect(await world.requests.facts(world.run, ONE)).toMatchObject({ is_merging: true });
    expect(() => world.requests.stopMerge(world.run.id)).toThrow('The merge is already on its way to GitHub');
    expect(approvals(world)).toEqual(['sending']);
    world.add(TWO);
    world.requests.stopMerge(world.run.id);
  });

  it('without github no run has a pull request and none is asked for', async () => {
    const { run } = new RequestWorld();
    expect(await noPullRequests.facts(run, ONE)).toBeNull();
    expect(await noPullRequests.remarks(run, 'session')).toEqual([]);
    noPullRequests.sentBack(run.id);
    noPullRequests.stopMerge(run.id);
    expect(() => noPullRequests.add(run.id, ONE)).toThrow(`Run ${run.id} has no pull request, so ${ONE} cannot be published`);
  });
});
