import { describe, expect, it } from 'vitest';
import type { CheckOutcome } from '../../core/pullRequests.ts';
import { inserted, sql } from '../../database/sql.ts';
import { ONE, RequestWorld, TWO } from '../../test/requestWorld.ts';
import { NOW } from '../../test/samples.ts';

const MINUTE = 60;
const HOUR = 60 * MINUTE;

function publishedWorld(...checks: readonly CheckOutcome[]): RequestWorld {
  const world = new RequestWorld();
  world.add(ONE);
  world.github.checks(...checks);
  return world;
}

function refuse(world: RequestWorld): void {
  const approval = { run_id: world.run.id, commit_sha: ONE, approved_by: 'owner', approved_at: NOW, state: 'refused' };
  world.database.run(sql`INSERT INTO run_approvals ${inserted(approval)}`);
}

const refusals = ({ database }: RequestWorld): number => database.all(sql`SELECT state FROM run_approvals`).length;

describe('when the checks are read', () => {
  it('running checks are read every 30 seconds and finished ones every 5 minutes', async () => {
    const world = publishedWorld('passed', 'pending');
    await world.tick();
    expect(world.judged()).toEqual(['waiting', 'open', null]);
    world.github.checks('passed', 'passed');
    await world.after(29);
    expect(world.judged()).toEqual(['waiting', 'open', null]);
    await world.after(1);
    expect(world.judged()).toEqual(['passed', 'open', null]);
    world.github.checks('passed', 'failed');
    await world.after(4 * MINUTE);
    expect(world.judged()).toEqual(['passed', 'open', null]);
    await world.after(MINUTE);
    expect(world.judged()).toEqual(['failed', 'open', null]);
  });

  it('a failed read keeps the last answer and is tried again in a minute', async () => {
    const world = publishedWorld('pending');
    await world.tick();
    world.github.checks('passed');
    world.github.failsAt('unreachable', 'read');
    await world.after(30);
    expect(world.judged()).toEqual(['waiting', 'open', 'unreachable']);
    const { reads } = world.github;
    await world.after(59);
    expect(world.github.reads).toBe(reads);
    world.github.works();
    await world.after(1);
    expect(world.judged()).toEqual(['passed', 'open', null]);
  });

  it('a run that is done is not read', async () => {
    const world = publishedWorld();
    await world.tick();
    expect(world.github.reads).toBe(1);
    world.setState('completed');
    await world.after(10 * MINUTE);
    expect(world.github.reads).toBe(1);
  });

  it.each(['closed', 'merged'] as const)('a pull request that ended by hand is noticed and read no more', async (ended) => {
    const world = publishedWorld('passed');
    await world.tick();
    world.github.end(7, ended);
    await world.after(5 * MINUTE);
    expect(world.judged()).toEqual([ended, ended, null]);
    const { reads } = world.github;
    await world.after(10 * MINUTE);
    expect(world.github.reads).toBe(reads);
  });

  it('an answer that arrives after the pull request was closed does not open it again', async () => {
    const world = publishedWorld('passed');
    world.github.before = (call) => {
      if (call === 'read') world.set(sql`state = 'closed'`);
    };
    await world.tick();
    expect(world.judged()).toEqual([null, 'closed', null]);
  });

  it('a pull request is read where it is after the project got another address', async () => {
    const world = publishedWorld();
    await world.tick();
    world.remoteUrl = () => Promise.resolve('https://github.com/someone/copy.git');
    world.github.end(7, 'merged');
    await world.after(30);
    expect(world.row()).toEqual([ONE, 7, 'merged', null]);
  });

  it('an unexpected error is written into the log, and a stop is none', async () => {
    const world = publishedWorld();
    const broken = new Error('broken');
    world.github.before = (call) => {
      if (call === 'read') throw broken;
    };
    await world.tick();
    expect(world.errors).toEqual([[`The checks of run ${world.run.id} were not read`, broken]]);
    world.github.before = (call) => {
      if (call !== 'read') return;
      world.stopped.abort();
      throw broken;
    };
    await world.after(MINUTE);
    expect(world.errors).toHaveLength(1);
  });
});

describe('how long a run waits for its checks', () => {
  it('a restart goes on with the saved times', async () => {
    const world = publishedWorld();
    await world.tick();
    await world.after(14 * MINUTE);
    expect(world.judged()).toEqual(['waiting', 'open', null]);
    world.restart();
    await world.after(MINUTE);
    expect(world.judged()).toEqual(['no_checks', 'open', null]);
  });

  it('the 2 hours count from the start of the newest wait', async () => {
    const world = publishedWorld('passed');
    await world.tick();
    await world.after(3 * HOUR);
    world.github.checks('pending');
    await world.after(5 * MINUTE);
    expect(world.judged()).toEqual(['waiting', 'open', null]);
    world.restart();
    await world.after(119 * MINUTE);
    expect(world.judged()).toEqual(['waiting', 'open', null]);
    await world.after(MINUTE);
    expect(world.judged()).toEqual(['silent', 'open', null]);
    await world.after(5 * MINUTE);
    expect(world.judged()).toEqual(['silent', 'open', null]);
  });

  it('a project without checks keeps its answer', async () => {
    const world = publishedWorld();
    await world.tick();
    for (let hour = 0; hour < 3; hour += 1) {
      await world.after(HOUR);
      expect(world.judged()).toEqual(['no_checks', 'open', null]);
    }
    world.github.checks('pending');
    await world.after(5 * MINUTE);
    expect(world.judged()).toEqual(['waiting', 'open', null]);
  });
});

describe('a newer commit', () => {
  it('the answer for an old commit does not count for the new one', async () => {
    const world = publishedWorld('passed');
    await world.tick();
    expect(world.judged()).toEqual(['passed', 'open', null]);
    world.add(ONE);
    expect(world.judged()).toEqual(['passed', 'open', null]);
    world.add(TWO);
    expect(world.judged()).toEqual([null, 'open', null]);
    world.github.failsAt('unreachable', 'read');
    await world.tick();
    expect(world.judged()).toEqual([null, 'open', 'unreachable']);
    world.github.works();
    await world.after(MINUTE);
    expect(world.judged()).toEqual(['waiting', 'open', null]);
  });

  it.each([false, true])('an answer that arrives after a newer commit is dropped', async (fails) => {
    const world = publishedWorld('passed');
    world.github.failsAt('unreachable', ...(fails ? ['read'] : []));
    const reach = world.github.before;
    world.github.before = (call) => {
      if (call === 'read') world.add(TWO);
      reach(call);
    };
    await world.tick();
    expect(world.github.reads).toBe(1);
    expect(world.judged()).toEqual([null, 'open', null]);
  });
});

describe('what the checks say', () => {
  const passedCommits = (world: RequestWorld) => world.stored.runs.runFacts(world.run.id).checks_passed;

  it('a failed check is saved with its log for the agent', async () => {
    const world = publishedWorld();
    world.stored.runs.recordHead(world.run.id, ONE, { handedOver: true });
    const check = { may_be_required: true };
    world.github.reading = {
      ...world.github.reading,
      has_conflict: false,
      checks: [
        { ...check, name: 'lint', outcome: 'passed', url: 'https://x/job/1' },
        { ...check, name: 'tests', outcome: 'failed', url: 'https://x/job/2' },
      ],
    };
    world.github.logs.set('https://x/job/1', 'fine').set('https://x/job/2', 'boom\n##[error]1 failed');
    world.github.failsAt('unreachable', 'log');
    await world.tick();
    expect(passedCommits(world)).toEqual(new Map());
    world.github.works();
    await world.after(MINUTE);
    expect(passedCommits(world)).toEqual(new Map([[ONE, false]]));
    expect(world.logs.get(ONE)).toBe('The check tests failed. https://x/job/2\nboom\n##[error]1 failed');
  });

  it('passed checks let the run go on', async () => {
    const world = publishedWorld('passed');
    world.stored.runs.recordHead(world.run.id, ONE, { handedOver: true });
    await world.tick();
    expect(passedCommits(world)).toEqual(new Map([[ONE, true]]));
  });

  it('a refused merge is forgotten when the checks pass again, and kept while they stay passed', async () => {
    const world = publishedWorld('pending');
    await world.tick();
    world.github.checks('passed');
    refuse(world);
    await world.after(30);
    expect(refusals(world)).toBe(0);
    refuse(world);
    await world.after(5 * MINUTE);
    expect(refusals(world)).toBe(1);
  });

  it('a conflict brings the newest base before the run may fix it', async () => {
    const world = publishedWorld('passed');
    world.github.reading = { ...world.github.reading, has_conflict: true };
    await world.tick();
    const copy = { project: world.run.project_id, url: 'https://github.com/someone/project.git', base: 'main' };
    expect(world.git.refreshed).toEqual([copy]);
    expect(world.recheck()).toEqual([null, null, null]);
    world.set(sql`conflict_fix = 'wanted'`);
    const during: unknown[] = [];
    world.git.whileAsked = () => during.push(world.recheck()[2]);
    await world.after(1);
    expect(during).toEqual(['wanted']);
    expect(world.recheck()).toEqual([null, null, 'ready']);
    world.github.checks('passed');
    await world.after(5 * MINUTE);
    expect(world.recheck()).toEqual([null, null, null]);
  });
});

describe('checks that start again', () => {
  it('broken ones start again once, and then the run asks', async () => {
    const world = publishedWorld('broken');
    await world.tick();
    expect([world.judged()[0], ...world.recheck()]).toEqual(['waiting', 'wanted', ONE, null]);
    await world.tick();
    expect([world.github.reruns, ...world.recheck()]).toEqual([[ONE], null, ONE, null]);
    await world.after(30);
    expect([world.github.reruns, world.judged()[0]]).toEqual([[ONE], 'broken']);
  });

  const again = async (): Promise<RequestWorld> => {
    const world = publishedWorld();
    await world.tick();
    world.github.canRerun = false;
    world.set(sql`recheck = 'wanted'`);
    return world;
  };

  it.each(['', 'close', 'reopen'])(
    'ones that never came start with a close and a reopen, also when %s fails or its answer is lost',
    async (call) => {
      for (const breaks of [
        (world: RequestWorld) => world.github.failsAt('unreachable', call),
        (world: RequestWorld) => world.github.losesAnswerOnce(call),
      ]) {
        const world = await again();
        breaks(world);
        await world.after(1);
        world.restart();
        world.github.works();
        await world.after(MINUTE);
        expect(world.github.states()).toEqual(['open']);
        expect([...world.recheck(), ...world.judged()]).toEqual([null, null, null, 'waiting', 'open', null]);
      }
    },
  );

  it.each(['read', 'close', 'reopen'])('a cancel during %s still closes the pull request', async (call) => {
    const world = await again();
    world.github.before = (reached) => {
      if (reached === call) world.setState('cancelled');
    };
    await world.after(1);
    world.github.works();
    await world.after(MINUTE);
    expect(world.github.states()).toEqual(['closed']);
  });

  it.each(['closed', 'merged'] as const)('a pull request that was %s by hand meanwhile does not start again', async (ended) => {
    const world = await again();
    world.github.end(7, ended);
    await world.after(1);
    expect(world.judged()).toEqual([ended, ended, null]);
    expect(world.github.reruns).toEqual([]);
  });

  const closedByNightdokk = async (): Promise<RequestWorld> => {
    const world = await again();
    world.github.failsAt('unreachable', 'reopen');
    await world.after(1);
    expect([world.github.states(), world.recheck()[0]]).toEqual([['closed'], 'reopening']);
    return world;
  };

  it('a newer commit waits until the pull request is open again', async () => {
    const world = await closedByNightdokk();
    world.add(TWO);
    await world.tick();
    expect([world.github.states(), world.row()]).toEqual([['closed'], [ONE, 7, 'open', null]]);
    world.github.works();
    await world.after(MINUTE);
    await world.tick();
    expect([world.github.states(), world.row()]).toEqual([['open'], [TWO, 7, 'open', null]]);
  });

  it('a merge by hand counts also when a newer commit waits', async () => {
    const world = await closedByNightdokk();
    world.add(TWO);
    world.github.end(7, 'merged');
    await world.after(MINUTE);
    expect(world.row()).toEqual([ONE, 7, 'merged', null]);
  });

  it.each([
    ['a cancel', (world: RequestWorld) => world.setState('cancelled')],
    [
      'a newer commit',
      (world: RequestWorld) => {
        world.add(TWO);
        world.set(sql`recheck = 'wanted'`);
      },
    ],
  ])('%s before the close leaves the pull request open for the publishing', async (_, happens) => {
    const world = await again();
    const calls: string[] = [];
    world.github.before = (call) => {
      calls.push(call);
      if (call === 'rerun') happens(world);
    };
    await world.checks.looks.tick(world.stopped.signal);
    expect(calls).toEqual(['read', 'rerun']);
  });

  it('a wish to start again during a read is not lost', async () => {
    const world = publishedWorld('passed');
    world.github.before = (call) => {
      if (call === 'read') world.set(sql`recheck = 'wanted'`);
    };
    await world.tick();
    expect([world.judged()[0], world.recheck()[0]]).toEqual([null, 'wanted']);
  });

  it('broken checks of an older commit do not start the newer one again', async () => {
    const world = publishedWorld('broken');
    world.github.before = (call) => {
      if (call === 'read') world.add(TWO);
    };
    await world.tick();
    expect(world.recheck()).toEqual([null, null, null]);
  });

  it('broken checks take back a refused merge', async () => {
    const world = publishedWorld('broken');
    refuse(world);
    await world.tick();
    expect(refusals(world)).toBe(0);
  });
});
