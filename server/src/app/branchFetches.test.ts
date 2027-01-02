/* eslint-disable security/detect-non-literal-fs-filename -- every file is in the folder of its test */
import { chmodSync, writeFileSync } from 'node:fs';
import { expect, it, onTestFinished, vi } from 'vitest';
import { changeSession, type Session } from '../core/session.ts';
import { FetchWorld, FIRST, LATER } from '../test/fetchWorld.ts';
import { ID, idOf } from '../test/samples.ts';
import { SessionWorld } from '../test/sessionWorld.ts';
import { aRun, aStep } from '../test/storedRuns.ts';
import { storedSession } from '../test/storedSession.ts';
import { SqliteOrchestratorRepository } from '../database/orchestrators.ts';

const ENDED = { state: 'completed', container_id: 'c1' } as const;

function ended(fields: Partial<Session> = {}): FetchWorld {
  const world = new FetchWorld();
  world.world.records.sessions.updateSession(changeSession(world.session, { ...ENDED, ...fields }));
  world.world.podman.all.clear();
  return world;
}

function endedStep(): FetchWorld {
  const { database } = storedSession();
  new SqliteOrchestratorRepository(database).createRun(aRun(7));
  const session = aStep(2, 7, ENDED);
  const world = new SessionWorld(database, session);
  world.records.sessions.createSession(session);
  return new FetchWorld(world);
}

function comesBackToLife({ world }: FetchWorld): string {
  const container_id = world.podman.add(world.session.id, { running: true, started: true });
  world.records.sessions.updateSession(changeSession(world.stored(), { container_id }));
  return container_id;
}

const warnings = ({ world }: FetchWorld): unknown[] => world.log.warning.mock.calls.map(([message]) => message as unknown);

it.each([{}, { state: 'failed' }, { state: 'cancelled' }] as const)('every finished session is fetched: %j', async (fields) => {
  const world = ended(fields);
  const container = comesBackToLife(world);
  await world.tick();
  expect(world.clones.projectHeads).toEqual([FIRST]);
  expect(world.clones.folders).toEqual([{ id: ID, folder: 'owner' }]);
  expect(world.session.branch_fetch).toEqual({ kind: 'fetched', at: world.world.now, head: FIRST });
  expect(world.world.podman.all.get(container)?.running).toBe(false);
  expect(world.clones.all.size).toBe(1);
});

it('a session that still works or waits is not fetched, and its archive is', async () => {
  const world = new FetchWorld();
  await world.tick();
  await expect(world.branches.fetchOnce(world.session.id)).resolves.toBeNull();
  await world.world.report('waiting_input');
  await world.tick();
  expect(world.clones.projectHeads).toEqual([]);
  await world.world.archive();
  await world.tick();
  expect(world.clones.projectHeads).toEqual([FIRST]);
});

it('a session of its own does not wait for the search for secrets', async () => {
  const world = ended();
  world.clones.isSearchReady = false;
  world.clone.secrets.push({ rule: 'a-rule', where: 'a.txt:2' });
  await world.tick();
  expect(world.session.branch_fetch?.kind).toBe('fetched');
});

it('an archive that waits never makes the fetch fail, also after a restart', async () => {
  const world = ended();
  comesBackToLife(world);
  world.world.stops.acceptArchive(world.session.id);
  for (let round = 0; round < 3; round += 1) {
    await world.tick();
    await expect(world.branches.fetchOnce(world.session.id)).resolves.toBeNull();
  }
  world.world.restart();
  world.restart();
  await world.tick();
  expect(world.session).toMatchObject({ archiving: true, branch_fetch: null });
  await world.world.stops.carryOut(world.session.id);
  await world.tick();
  expect(world.clones.projectHeads).toEqual([FIRST]);
  expect(warnings(world)).toEqual([]);
});

it('a fetched branch is not fetched again', async () => {
  const world = ended();
  await world.tick();
  world.clones.projectHeads.length = 0;
  await world.tick();
  await expect(world.branches.fetchOnce(world.session.id)).resolves.toMatchObject({ kind: 'fetched' });
  expect(world.clones.projectHeads).toEqual([]);
  await expect(world.branches.fetch(world.session.id)).resolves.toMatchObject({ kind: 'fetched' });
  await expect(world.branches.fetch(world.session.id)).resolves.toMatchObject({ kind: 'up_to_date', head: FIRST });
});

it('two looks at the same time fetch once', async () => {
  const world = ended();
  const looks = await Promise.all([world.tick(), world.branches.fetchOnce(world.session.id), world.tick()]);
  expect(looks[1]).toMatchObject({ kind: 'fetched' });
  expect(world.clones.folders).toHaveLength(1);
});

it('a failed fetch is saved with its reason and not repeated by itself', async () => {
  const world = ended();
  world.clones.problem = 'no repository';
  await world.tick();
  expect(world.session.branch_fetch).toEqual({ kind: 'failed', at: world.world.now, error: 'no repository' });
  expect(warnings(world)).toEqual([`Branch fetch failed for session ${world.session.id}: no repository`]);
  world.clones.problem = null;
  await world.tick();
  expect(world.clones.projectHeads).toEqual([]);
});

it('a session without a workspace is settled once', async () => {
  const world = ended();
  world.clones.all.clear();
  await world.tick();
  expect(world.session.branch_fetch).toEqual({ kind: 'no_workspace', at: world.world.now, head: null });
  expect(world.world.records.sessions.listUnfetchedSessions()).toEqual([]);
});

it('commits are fetched once podman answers again', async () => {
  const world = ended();
  const container = comesBackToLife(world);
  world.world.podman.isAvailable = false;
  await world.tick();
  await world.tick();
  expect(world.session.branch_fetch).toBeNull();
  expect(world.world.podman.calls).toEqual([]);
  expect(warnings(world)).toEqual([`A branch fetch waits for Podman, first for ${world.session.id}: Podman is not responding`]);
  world.world.podman.isAvailable = true;
  await world.tick();
  expect(world.clones.projectHeads).toEqual([FIRST]);
  expect(world.world.podman.all.get(container)?.running).toBe(false);
  world.world.podman.isAvailable = false;
  await world.branches.fetch(world.session.id);
  expect(warnings(world)).toHaveLength(2);
});

it('a fetch that fails while podman goes away is not saved as failed', async () => {
  const world = ended();
  world.forbid('Acme Rocket');
  world.clones.problem = 'broken off';
  world.clones.afterLook = () => {
    world.world.podman.isAvailable = false;
  };
  await world.tick();
  expect(world.session.branch_fetch).toBeNull();
});

it('nothing is touched before the recovery of the node', async () => {
  const world = ended();
  comesBackToLife(world);
  world.unrecovered.add(ID);
  await world.tick();
  await expect(world.branches.fetch(world.session.id)).resolves.toBeNull();
  expect(world.world.podman.calls).toEqual([]);
  expect(world.session.branch_fetch).toBeNull();
  world.unrecovered.clear();
  await world.tick();
  expect(world.clones.projectHeads).toEqual([FIRST]);
});

it('only the sessions of the asked node are fetched', async () => {
  const world = ended();
  await world.branches.fetchAll(idOf(9));
  expect(world.session.branch_fetch).toBeNull();
});

it('a container that cannot be stopped is tried in two rounds before the fetch fails', async () => {
  const world = ended();
  const container = comesBackToLife(world);
  let refused = 0;
  world.world.podman.pause = (label) => {
    if (label !== `stop ${container}`) return Promise.resolve('works');
    refused += 1;
    return Promise.resolve('refused');
  };
  await world.tick();
  expect(refused).toBeGreaterThan(0);
  expect(world.session.branch_fetch).toBeNull();
  await world.tick();
  expect(world.session.branch_fetch).toMatchObject({
    kind: 'failed',
    error: expect.stringMatching(/^The container did not stop: /) as string,
  });
  expect(world.clones.projectHeads).toEqual([]);

  await world.branches.fetch(world.session.id);
  expect(world.session.branch_fetch).toMatchObject({ kind: 'failed' });
  world.world.podman.pause = () => Promise.resolve('works');
  await expect(world.branches.fetch(world.session.id)).resolves.toMatchObject({ kind: 'fetched' });
});

it('an outage during a stop is not one of the two rounds', async () => {
  const world = ended();
  const container = comesBackToLife(world);
  const { podman } = world.world;
  podman.pause = (label) => {
    if (label === `stop ${container}`) podman.isAvailable = false;
    return Promise.resolve('works');
  };
  await world.tick();
  expect(podman.isAvailable).toBe(false);
  podman.isAvailable = true;
  podman.pause = (label) => Promise.resolve(label === `stop ${container}` ? 'refused' : 'works');
  await world.tick();
  expect(world.session.branch_fetch).toBeNull();
  await world.tick();
  expect(world.session.branch_fetch?.kind).toBe('failed');
});

it('a container that stops in the second round does not fail the fetch', async () => {
  const world = ended();
  const container = comesBackToLife(world);
  world.world.podman.pause = (label) => Promise.resolve(label === `stop ${container}` ? 'refused' : 'works');
  await world.tick();
  world.world.podman.pause = () => Promise.resolve('works');
  await world.tick();
  expect(world.session.branch_fetch?.kind).toBe('fetched');

  comesBackToLife(world);
  world.world.podman.pause = (label) => Promise.resolve(label.startsWith('stop ') ? 'refused' : 'works');
  await expect(world.branches.fetch(world.session.id)).resolves.toBeNull();
});

it('a mention is refused with its place, the message and only its own phrase', async () => {
  const world = ended();
  world.forbid('Acme Rocket', 'Other Secret');
  writeFileSync(world.environment.NIGHTDOKK_FORBIDDEN_MESSAGE ?? '', 'Say it another way.\n');
  world.clone.texts.push(
    { where: 'the message of commit 1234', text: 'feat: like acme-rocket', path: null },
    { where: 'the message of commit 1234', text: 'feat: like acme-rocket', path: null },
    { where: 'the name of AcmeRocket_notes.txt (commit 1234)', text: 'AcmeRocket_notes.txt', path: null },
  );
  await world.tick();
  expect(world.clones.projectHeads).toEqual([]);
  expect(world.session.branch_fetch).toEqual({
    kind: 'forbidden_mention',
    at: world.world.now,
    report: [
      'Forbidden mention of "Acme Rocket" in the message of commit 1234',
      'Forbidden mention of "Acme Rocket" in the name of AcmeRocket_notes.txt (commit 1234)',
      '',
      'Say it another way.',
    ].join('\n'),
  });
});

it('at most 20 places are named, and the fallback message stands in for a missing file', async () => {
  const world = ended();
  world.forbid('Acme Rocket');
  for (let line = 1; line <= 25; line += 1) {
    world.clone.texts.push({ where: `a.txt:${String(line)}`, text: 'Acme Rocket, Acme Rocket', path: 'a.txt' });
  }
  await world.tick();
  const fetch = world.session.branch_fetch;
  const report = fetch?.kind === 'forbidden_mention' ? fetch.report.split('\n') : [];
  expect(report).toHaveLength(22);
  expect(report[19]).toBe('Forbidden mention of "Acme Rocket" in a.txt:20');
  expect(report[21]).toBe('This phrase is on your local list of forbidden mentions. Rewrite the text without it.');
});

it('the search ends with the 20th place', async () => {
  const world = ended();
  world.forbid('Acme Rocket');
  const read = vi.fn(() => 'Acme Rocket');
  for (let line = 1; line <= 25; line += 1) {
    world.clone.texts.push({
      where: `a.txt:${String(line)}`,
      path: 'a.txt',
      get text() {
        return read();
      },
    });
  }
  await world.tick();
  expect(world.session.branch_fetch?.kind).toBe('forbidden_mention');
  expect(read).toHaveBeenCalledTimes(20);
});

it('a message with a mention in every line names 20 places, also when others came before it', async () => {
  const world = ended();
  world.forbid('Acme Rocket');
  world.clone.texts.push(
    { where: 'the author name of commit 1234', text: 'Acme Rocket', path: null },
    { where: 'the message of commit 1234', text: 'Acme Rocket, Acme Rocket\n'.repeat(25), path: null },
  );
  await world.tick();
  const fetch = world.session.branch_fetch;
  const report = fetch?.kind === 'forbidden_mention' ? fetch.report.split('\n') : [];
  expect(report).toHaveLength(22);
  expect(report[19]).toBe('Forbidden mention of "Acme Rocket" in the message of commit 1234, line 19');
});

it('a long search lets the server answer others in between', async () => {
  const world = ended();
  world.forbid('Acme Rocket');
  let now = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 1000));
  onTestFinished(() => clock.mockRestore());
  const others: number[] = [];
  for (let line = 1; line <= 5; line += 1) {
    world.clone.texts.push({
      where: `a.txt:${String(line)}`,
      path: 'a.txt',
      get text() {
        setImmediate(() => others.push(line));
        expect(others).toHaveLength(line - 1);
        return 'nothing to see';
      },
    });
  }
  await world.tick();
  expect(world.session.branch_fetch?.kind).toBe('fetched');
  expect(others).toEqual([1, 2, 3, 4, 5]);
});

it('without a list nothing is refused', async () => {
  const world = ended();
  world.clone.texts.push({ where: 'a.txt:1', text: 'Acme Rocket', path: 'a.txt' });
  await world.tick();
  expect(world.session.branch_fetch?.kind).toBe('fetched');
});

it('a list that cannot be read fails the fetch and never counts as an empty one', async () => {
  const world = ended();
  writeFileSync(world.environment.NIGHTDOKK_FORBIDDEN_PHRASES ?? '', Uint8Array.of(0xff));
  await world.tick();
  expect(world.session.branch_fetch?.kind).toBe('failed');
  expect(world.clones.projectHeads).toEqual([]);
  const closed = ended();
  closed.forbid('Acme Rocket');
  chmodSync(closed.environment.NIGHTDOKK_FORBIDDEN_PHRASES ?? '', 0);
  await closed.tick();
  expect(closed.session.branch_fetch?.kind).toBe('failed');
});

it('a commit made after the check is checked before it reaches the project', async () => {
  const world = ended();
  world.forbid('Acme Rocket');
  world.clones.afterLook = (clone) => {
    clone.head = LATER;
    clone.texts.push({ where: 'the message of commit b', text: 'Acme Rocket', path: null });
    world.clones.afterLook = () => undefined;
  };
  await world.tick();
  expect(world.session.branch_fetch).toBeNull();
  expect(warnings(world)).toEqual([`The branch fetch of session ${world.session.id} starts again: The branch moved`]);
  await world.tick();
  expect(world.session.branch_fetch?.kind).toBe('forbidden_mention');
  expect(world.clones.projectHeads).toEqual([]);
});

it('a secret in the commits of a run never reaches the project, and fixed commits do', async () => {
  const world = endedStep();
  world.clone.secrets.push({ rule: 'a-rule', where: 'a.txt:2 (commit 1234)' });
  await world.tick();
  expect(world.clones.projectHeads).toEqual([]);
  expect(world.session.branch_fetch).toMatchObject({
    kind: 'forbidden_mention',
    report: expect.stringMatching(/^A secret \(a-rule\) in a\.txt:2 \(commit 1234\)\n\nTake each secret out/) as string,
  });
  world.clone.secrets.length = 0;
  await world.branches.fetch(world.session.id);
  expect(world.clones.projectHeads).toEqual([FIRST]);
  expect(world.clones.folders).toEqual([{ id: ID, folder: 'copy' }]);
});

it('a mention and a secret are told together', async () => {
  const world = endedStep();
  world.forbid('Acme Rocket');
  world.clone.texts.push({ where: 'a commit', text: 'Acme Rocket', path: null });
  world.clone.secrets.push({ rule: 'a-rule', where: 'a.txt:1' });
  await world.tick();
  expect(world.session.branch_fetch).toMatchObject({
    report: expect.stringMatching(/^Forbidden mention of "Acme Rocket" in a commit\n\n.*\n\nA secret \(a-rule\) in a\.txt:1\n/) as string,
  });
});

it('commits that changed between the two checks are checked again', async () => {
  const world = endedStep();
  world.forbid('Acme Rocket');
  world.clones.afterLook = (clone) => {
    clone.head = LATER;
    world.clones.afterLook = () => undefined;
  };
  await world.tick();
  expect(world.session.branch_fetch).toBeNull();
  expect(world.clones.projectHeads).toEqual([]);
  const { branch_name } = world.session;
  expect(warnings(world)).toEqual([expect.stringContaining(`${branch_name} got a commit between two checks`)]);
  await world.tick();
  expect(world.clones.projectHeads).toEqual([LATER]);
});

it('commits of a run wait while the search is not installed, which is said once', async () => {
  const world = endedStep();
  const container = comesBackToLife(world);
  world.clones.isSearchReady = false;
  await world.tick();
  await world.tick();
  expect(world.session.branch_fetch).toBeNull();
  expect(world.clones.projectHeads).toEqual([]);
  expect(world.world.podman.all.get(container)?.running).toBe(true);
  expect(warnings(world)).toEqual(['The search for secrets is not installed, so runs wait for it']);
  world.clones.isSearchReady = true;
  await world.tick();
  expect(world.clones.projectHeads).toEqual([FIRST]);
  world.clones.isSearchReady = false;
  await world.branches.fetch(world.session.id);
  expect(warnings(world)).toHaveLength(2);
});

it('a mistake in the code is not saved as a failed fetch', async () => {
  const world = ended();
  world.forbid('Acme Rocket');
  world.clones.afterLook = () => {
    throw new TypeError('a mistake');
  };
  await expect(world.tick()).rejects.toThrow('a mistake');
  expect(world.session.branch_fetch).toBeNull();
});

it('a stored session keeps what changed during the fetch', async () => {
  const world = ended();
  world.forbid('Acme Rocket');
  world.clones.afterLook = () => {
    world.world.records.sessions.updateSession({ ...world.session, title: 'New title' });
  };
  await world.tick();
  expect(world.session).toMatchObject({ title: 'New title', branch_fetch: { kind: 'fetched' } });
});
