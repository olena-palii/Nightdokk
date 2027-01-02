import { describe, expect, it } from 'vitest';
import { inserted, sql } from '../../database/sql.ts';
import { ONE, RequestWorld, TWO } from '../../test/requestWorld.ts';
import { idOf, NOW } from '../../test/samples.ts';
import { SqliteRequestMergesRepository } from './repository.ts';
import { RequestMerges } from './requestMerges.ts';

const MINUTE = 60;

class MergeWorld extends RequestWorld {
  merges = this.#newMerges();

  #newMerges(): RequestMerges {
    const { executors, clock, log } = this.shared;
    return new RequestMerges({ executors, clock, log, repository: new SqliteRequestMergesRepository(this.database) });
  }

  override restart(): void {
    super.restart();
    if ('merges' in this) this.merges = this.#newMerges();
  }

  async look(seconds = 0): Promise<void> {
    this.pass(seconds);
    await this.merges.looks.tick(this.stopped.signal);
  }

  approve(commit = ONE): void {
    const approval = { run_id: this.run.id, commit_sha: commit, approved_by: 'owner', approved_at: NOW, state: 'wanted' };
    this.database.run(sql`DELETE FROM run_approvals`);
    this.database.run(sql`INSERT INTO run_approvals ${inserted(approval)}`);
  }

  approval(): unknown[] {
    const row = this.database.get(sql`SELECT state, message, merged_commit FROM run_approvals`);
    return row === undefined ? [] : Object.values(row);
  }

  commentThatIs(state: string): void {
    const comment = { run_id: this.run.id, comment_id: 'C1', url: 'https://x', text: 'Wait', settled: 1, state };
    this.database.run(sql`INSERT INTO run_comments ${inserted(comment)}`);
  }
}

async function readyWorld(): Promise<MergeWorld> {
  const world = new MergeWorld();
  world.stored.runs.recordHead(world.run.id, ONE, { handedOver: true });
  world.add(ONE);
  world.github.checks('passed');
  world.github.reading = { ...world.github.reading, title: 'feat: one' };
  await world.tick();
  world.setState('waiting_input');
  return world;
}

const mergedOnce = [{ commit: ONE, title: 'feat: one (#7)' }];

describe('an approved merge', () => {
  it('merges the approved commit once', async () => {
    const world = await readyWorld();
    await world.look();
    expect(world.github.merges).toEqual([]);
    world.approve();
    await world.look();
    await world.look(MINUTE);
    expect(world.github.merges).toEqual(mergedOnce);
    expect(world.approval()).toEqual(['merged', null, 'f'.repeat(40)]);
    expect(world.row()).toEqual([ONE, 7, 'merged', null]);
  });

  it.each(['fails', 'loses'])('a merge whose answer is missing is read before it is sent again: %s', async (trouble) => {
    const world = await readyWorld();
    if (trouble === 'fails') world.github.failsAt('unreachable', 'merge');
    else world.github.losesAnswerOnce('merge');
    world.approve();
    await world.look();
    expect(world.approval()[0]).toBe('sending');
    expect(() => world.requests.stopMerge(world.run.id)).toThrow('on its way');
    world.github.works();
    world.restart();
    await world.look();
    expect(world.github.merges).toEqual(mergedOnce);
    expect(world.approval()[0]).toBe('merged');
  });

  it('the computer of the run merges, and an old problem goes away', async () => {
    const world = await readyWorld();
    const second = { id: idOf(9), name: 'second', transport: 'local', capabilities_json: '[]', status: 'online', created_at: NOW };
    world.database.run(sql`INSERT INTO nodes ${inserted(second)}`);
    world.database.run(sql`UPDATE orchestrator_runs SET node_id = ${second.id} WHERE id = ${world.run.id}`);
    world.set(sql`problem = 'unreachable', problem_message = 'GitHub is away'`);
    world.nodes.splice(0);
    world.approve();
    await world.look();
    expect(world.nodes).toEqual([second.id]);
    expect(world.row()).toEqual([ONE, 7, 'merged', null]);
  });

  it('a merge that the checks noticed first is completed too', async () => {
    const world = await readyWorld();
    world.github.losesAnswerOnce('merge');
    world.approve();
    await world.look();
    await world.after(5 * MINUTE);
    expect(world.row()).toEqual([ONE, 7, 'merged', null]);
    await world.look();
    expect(world.approval()[0]).toBe('merged');
  });

  it('a pull request closed by hand is not merged although a merge was sent', async () => {
    const world = await readyWorld();
    world.github.failsAt('unreachable', 'merge');
    world.approve();
    await world.look();
    world.github.works();
    world.github.end(7, 'closed');
    await world.look(MINUTE);
    expect(world.github.merges).toEqual([]);
    expect([world.approval()[0], world.row()[2]]).toEqual(['refused', 'closed']);
  });

  it('a merge by hand of another commit says so', async () => {
    const world = await readyWorld();
    world.approve();
    world.github.end(7, 'merged');
    world.github.reading = { ...world.github.reading, head: TWO, merged_as: TWO };
    await world.look();
    expect(world.approval()).toEqual(['merged', 'GitHub merged another commit than the approved one', TWO]);
  });
});

describe('a merge that may not be sent', () => {
  it.each([
    ['a cancel', (world: MergeWorld) => world.setState('cancelled')],
    ['a newer commit', (world: MergeWorld) => world.add(TWO)],
    ['a wish to check again', (world: MergeWorld) => world.set(sql`recheck = 'wanted'`)],
    ['an end that the checks noticed', (world: MergeWorld) => world.set(sql`state = 'closed'`)],
    ['an open comment', (world: MergeWorld) => world.commentThatIs('open')],
    ['a comment the agent was told', (world: MergeWorld) => world.commentThatIs('told')],
  ])('%s during the read wins', async (_, happens) => {
    const world = await readyWorld();
    world.approve();
    world.github.before = (call) => {
      if (call === 'read') happens(world);
    };
    await world.look();
    expect(world.github.merges).toEqual([]);
    expect(world.approval()).toEqual(['wanted', null, null]);
  });

  it('an approval that was taken back during the read stays away', async () => {
    const world = await readyWorld();
    world.approve();
    world.github.before = (call) => {
      if (call === 'read') world.requests.stopMerge(world.run.id);
    };
    await world.look();
    expect([world.github.merges, world.approval()]).toEqual([[], []]);
  });

  it.each([
    ['a newer commit waits', ONE, (world: MergeWorld) => world.add(TWO)],
    ['the approved commit is not published yet', TWO, (world: MergeWorld) => world.add(TWO)],
    ['the checks start again', ONE, (world: MergeWorld) => world.set(sql`recheck = 'wanted'`)],
    ['the run works', ONE, (world: MergeWorld) => world.setState('running')],
  ])('an approval is not looked at while %s', async (_, commit, happens) => {
    const world = await readyWorld();
    world.stored.runs.recordHead(world.run.id, TWO, { handedOver: true });
    happens(world);
    world.approve(commit);
    const { reads } = world.github;
    await world.look();
    expect(world.github.reads).toBe(reads);
  });

  it('a comment after a merge that failed takes the merge back from its way', async () => {
    const world = await readyWorld();
    world.github.failsAt('unreachable', 'merge');
    world.approve();
    await world.look();
    world.github.works();
    world.commentThatIs('open');
    await world.look(MINUTE);
    expect([world.github.merges, world.approval()]).toEqual([[], ['wanted', null, null]]);
    world.requests.stopMerge(world.run.id);
  });

  it('a pull request that Nightdokk closed to start its checks again does not end', async () => {
    const world = await readyWorld();
    world.approve();
    world.github.before = (call) => {
      if (call !== 'read') return;
      world.set(sql`recheck = 'reopening'`);
      world.github.end(7, 'closed');
    };
    await world.look();
    expect([world.approval()[0], world.row()[2]]).toEqual(['wanted', 'open']);
  });

  it('unfinished checks are asked again after ten seconds', async () => {
    const world = await readyWorld();
    world.github.checks('pending');
    world.approve();
    await world.look();
    world.github.checks('passed');
    await world.look(9);
    expect(world.github.merges).toEqual([]);
    await world.look(1);
    expect(world.github.merges).toEqual(mergedOnce);
  });
});

describe('a new problem', () => {
  const readAt = (world: MergeWorld) => world.database.get(sql`SELECT read_at FROM run_pull_requests`)?.read_at;

  it('a check that fails while another is silent is not merged, although the owner chose to go on without checks', async () => {
    const world = await readyWorld();
    world.database.run(sql`UPDATE run_commits SET unchecked = 1`);
    world.github.checks('failed', 'pending');
    world.approve();
    await world.look(121 * MINUTE);
    expect([world.github.merges, world.approval()[1]]).toEqual([[], 'These checks failed: check 0']);
  });

  it('a conflict ends the approval, and the checks are read at once', async () => {
    const world = await readyWorld();
    world.github.reading = { ...world.github.reading, has_conflict: true };
    world.approve();
    expect(readAt(world)).not.toBeNull();
    await world.look();
    expect([world.github.merges, world.approval(), readAt(world)]).toEqual([[], [], null]);
  });

  it('a failed check refuses the merge and says why', async () => {
    const world = await readyWorld();
    world.github.checks('failed');
    world.approve();
    await world.look();
    expect([world.approval(), readAt(world)]).toEqual([['refused', 'These checks failed: check 0', null], null]);
  });

  it('a merge without checks is left to the rules of GitHub once the owner chose it', async () => {
    const world = await readyWorld();
    world.github.checks();
    world.approve();
    await world.look(16 * MINUTE);
    expect(world.approval()[1]).toContain('give no answer');
    world.database.run(sql`UPDATE run_commits SET unchecked = 1`);
    world.approve();
    await world.look(MINUTE);
    expect(world.github.merges).toEqual(mergedOnce);
  });
});

describe('a merge that GitHub does not take', () => {
  it('a refused merge says why and can be approved again', async () => {
    const world = await readyWorld();
    world.github.failsAt('refused', 'merge');
    world.approve();
    await world.look();
    expect(world.approval()).toEqual(['refused', 'merge did not work', null]);
    world.github.works();
    await world.look(10 * MINUTE);
    expect(world.github.merges).toEqual([]);
    world.approve();
    await world.look(MINUTE);
    expect(world.github.merges).toEqual(mergedOnce);
  });

  it.each(['unreachable', 'signed_out'] as const)(
    'one that is %s waits with the reason and tries again after a minute',
    async (problem) => {
      const world = await readyWorld();
      world.github.failsAt(problem, 'read');
      world.approve();
      await world.look();
      expect(world.approval()).toEqual(['wanted', 'read did not work', null]);
      world.github.works();
      await world.look(59);
      expect(world.github.merges).toEqual([]);
      await world.look(1);
      expect(world.github.merges).toEqual(mergedOnce);
    },
  );

  it('a stop is no answer, and another error is written into the log', async () => {
    const world = await readyWorld();
    const broken = new Error('broken');
    world.approve();
    world.github.before = () => {
      throw broken;
    };
    await world.look();
    expect(world.errors).toEqual([[`The pull request of run ${world.run.id} was not merged`, broken]]);
    world.github.failsAt('refused', 'read');
    const fails = world.github.before;
    world.github.before = (call) => {
      world.stopped.abort();
      fails(call);
    };
    await world.look(MINUTE);
    expect(world.approval()).toEqual(['wanted', null, null]);
  });
});
