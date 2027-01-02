import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { ExecutorFailedError, NodeUnavailableError, VcsError } from '../../core/errors.ts';
import { RemoteError } from '../../core/pullRequests.ts';
import { RequestWorld } from '../../test/requestWorld.ts';
import { inserted, sql } from '../../database/sql.ts';
import { idOf, NOW } from '../../test/samples.ts';
import { aRun, aStep } from '../../test/storedRuns.ts';
import { SqliteRunCopyRepository } from './repository.ts';
import { noCopies, RunCopies } from './runCopies.ts';

const MINUTE = 60;
const GITHUB = 'https://github.com/someone/project.git';

class CopyWorld extends RequestWorld {
  readonly copies = new RunCopies({ ...this.shared, repository: new SqliteRunCopyRepository(this.database) });

  async look(seconds = 0): Promise<void> {
    this.pass(seconds);
    await this.copies.tick(this.stopped.signal);
  }

  async folder(run = this.run): Promise<string> {
    const found = await this.copies.folderOf(run);
    return typeof found === 'string' ? found : `${found.kind}: ${found.message}`;
  }

  startsAgent(number = 2): void {
    this.stored.sessions.createSession(aStep(50 + number, number));
  }
}

const FETCHING = 'github: The newest project is being fetched from GitHub';

describe('the folder a run starts from', () => {
  it('a run waits until the newest project is fetched', async () => {
    const world = new CopyWorld();
    expect(await world.folder()).toBe(FETCHING);
    await world.look();
    expect(world.git.refreshed).toEqual([{ project: world.run.project_id, url: GITHUB, base: 'main' }]);
    expect(await world.folder()).toBe('copy');
  });

  it('a project that is not on GitHub starts from the folder of the owner', async () => {
    const world = new CopyWorld();
    world.remoteUrl = () => Promise.resolve(null);
    await world.look();
    expect([await world.folder(), world.git.refreshed]).toEqual(['owner', []]);
  });

  it('only the folder of the owner says where the project is', async () => {
    const world = new CopyWorld();
    const asked: unknown[] = [];
    world.remoteUrl = (project) => {
      asked.push(project);
      return Promise.resolve(GITHUB);
    };
    await world.look();
    await world.folder();
    const place = { id: world.run.project_id, folder: 'owner' };
    expect(asked).toEqual([place, place]);
  });

  it('a project that leaves github never gives its unpushed work', async () => {
    const world = new CopyWorld();
    await world.look();
    world.remoteUrl = () => Promise.resolve(null);
    await world.look(20 * MINUTE);
    expect(await world.folder()).toContain('not on GitHub any more');
    world.remoteUrl = () => Promise.resolve(GITHUB);
    await world.look(MINUTE);
    expect(await world.folder()).toBe('copy');
  });

  it('a server without GitHub uses the folder of the owner', async () => {
    expect(await noCopies.folderOf(aRun(2))).toBe('owner');
  });

  it('a run with an agent keeps its folder, whatever happens to the project', async () => {
    const world = new CopyWorld();
    world.stored.runs.createRun(aRun(3, { state: 'running' }));
    world.startsAgent(3);
    await world.look();
    world.startsAgent();
    world.remoteUrl = () => Promise.reject(new Error('nobody may ask'));
    await world.look(20 * MINUTE);
    expect(await world.folder()).toBe('copy');
    expect(await world.folder(aRun(3))).toBe('owner');
  });

  it('a copy that is ready while the address is read counts', async () => {
    const world = new CopyWorld();
    world.remoteUrl = async () => {
      world.remoteUrl = () => Promise.resolve(GITHUB);
      await world.look();
      return GITHUB;
    };
    expect(await world.folder()).toBe('copy');
  });

  it('a computer that does not answer holds the run, and a broken folder is an error', async () => {
    const world = new CopyWorld();
    world.remoteUrl = () => Promise.reject(new NodeUnavailableError());
    expect(await world.folder()).toBe('github: Podman is not responding');
    world.remoteUrl = () => Promise.reject(new VcsError('the folder is gone'));
    await expect(world.folder()).rejects.toThrow('the folder is gone');
  });
});

describe('fetching', () => {
  it('a waiting run gets a newer copy after four minutes, and one older than ten is not used', async () => {
    const world = new CopyWorld();
    await world.look();
    await world.look(4 * MINUTE - 1);
    expect(world.git.refreshed).toHaveLength(1);
    await world.look(1);
    expect(world.git.refreshed).toHaveLength(2);
    world.pass(10 * MINUTE - 1);
    expect(await world.folder()).toBe('copy');
    world.pass(1);
    expect(await world.folder()).toBe(FETCHING);
  });

  it('runs of one project share a fetch', async () => {
    const world = new CopyWorld();
    world.stored.runs.createRun(aRun(3));
    world.stored.runs.createRun(aRun(4, { state: 'cancelled' }));
    await world.look();
    expect(world.git.refreshed).toHaveLength(1);
    expect([await world.folder(), await world.folder(aRun(3)), await world.folder(aRun(4))]).toEqual(['copy', 'copy', 'owner']);
  });

  it('each computer fetches its own copy of a project, and keeps its own problem', async () => {
    const world = new CopyWorld();
    const node = { id: idOf(9), name: 'second', transport: 'local', capabilities_json: '[]', status: 'online', created_at: NOW };
    world.database.run(sql`INSERT INTO nodes ${inserted(node)}`);
    const other = aRun(3, { node_id: node.id });
    world.stored.runs.createRun(other);
    world.github.before = () => {
      world.github.works();
      throw new RemoteError('unreachable', 'GitHub is away');
    };
    await world.look();
    expect([await world.folder(), await world.folder(other)]).toEqual(['github: GitHub is away', 'copy']);
    await world.look(5 * MINUTE);
    expect(world.git.refreshed).toHaveLength(3);
    expect(new Set(world.nodes)).toEqual(new Set([world.run.node_id, node.id]));
  });

  it.each([
    new RemoteError('signed_out', 'Sign in to GitHub'),
    new VcsError('the fetch failed'),
    new ExecutorFailedError('the disk is full'),
  ])('a run waits with the reason and tries again after a minute: $message', async (error) => {
    const world = new CopyWorld();
    world.github.before = () => {
      throw error;
    };
    await world.look();
    expect(await world.folder()).toBe(`github: ${error.message}`);
    world.github.works();
    await world.look(MINUTE - 1);
    expect(world.git.refreshed).toEqual([]);
    await world.look(1);
    expect(await world.folder()).toBe('copy');
    world.pass(10 * MINUTE);
    expect(await world.folder()).toBe(FETCHING);
  });

  it('the reason goes away when the computer answers again', async () => {
    const world = new CopyWorld();
    world.remoteUrl = () => Promise.reject(new NodeUnavailableError());
    await world.look();
    world.remoteUrl = () => Promise.resolve(GITHUB);
    expect(await world.folder()).toBe('github: Podman is not responding');
    await world.look(MINUTE);
    expect(await world.folder()).toBe('copy');
    world.pass(10 * MINUTE);
    expect(await world.folder()).toBe(FETCHING);
  });

  it('a copy is old or new as of the start of a look', async () => {
    const world = new CopyWorld();
    await world.look();
    world.pass(4 * MINUTE - 1);
    const older = aRun(1, { id: idOf(3) });
    world.stored.runs.createRun(older);
    world.database.run(sql`UPDATE orchestrator_runs SET rowid = 0 WHERE id = ${older.id}`);
    world.git.whileAsked = () => world.pass(2);
    await world.look();
    expect(world.git.refreshed).toHaveLength(2);
    await world.look();
    expect(world.git.refreshed).toHaveLength(3);
  });

  it('a stop during a fetch is no error and no problem', async () => {
    const world = new CopyWorld();
    world.github.before = () => {
      world.stopped.abort();
      world.stopped.signal.throwIfAborted();
    };
    await world.look();
    expect(await world.folder()).toBe(FETCHING);
  });

  it('a stop also ends the fetch of the copy itself', async () => {
    const world = new CopyWorld();
    world.git.whileAsked = () => world.stopped.abort();
    await world.look();
    expect(await world.folder()).toBe(FETCHING);
  });

  it('a computer that does not answer is asked again after a minute', async () => {
    const world = new CopyWorld();
    let asked = 0;
    world.remoteUrl = () => {
      asked += 1;
      return Promise.reject(new NodeUnavailableError());
    };
    await world.look();
    await world.look(MINUTE - 1);
    expect(asked).toBe(1);
    await world.look(1);
    expect(asked).toBe(2);
  });

  it('a run that got its agent during the fetch keeps no time of a copy', async () => {
    const world = new CopyWorld();
    world.git.whileAsked = () => world.startsAgent();
    await world.look();
    expect(await world.folder()).toBe('owner');
  });

  it('a stop ends the look, and an unexpected error is not hidden', async () => {
    const world = new CopyWorld();
    world.github.before = () => {
      throw new Error('broken');
    };
    await expect(world.look()).rejects.toThrow('broken');
    world.stopped.abort();
    await world.look(MINUTE);
    expect(world.git.refreshed).toEqual([]);
  });

  it('the job looks until the stop', async () => {
    const world = new CopyWorld();
    world.git.whileAsked = () => world.stopped.abort();
    await world.copies.run(world.stopped.signal);
    expect(world.git.refreshed).toHaveLength(1);
  });

  it('a stop waits 10 seconds for a question that does not end', async () => {
    const world = new CopyWorld();
    const asking = Promise.withResolvers<undefined>();
    world.remoteUrl = () => {
      asking.resolve(undefined);
      return new Promise(() => undefined);
    };
    const ended = vi.fn();
    const running = world.copies.run(world.stopped.signal).then(ended);
    await asking.promise;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(() => void vi.useRealTimers());
    world.stopped.abort();
    await vi.advanceTimersByTimeAsync(9999);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await running;
  });
});
