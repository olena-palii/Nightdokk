import { setImmediate as nextRound } from 'node:timers/promises';
import { expect, it, onTestFinished, vi } from 'vitest';
import type { OpenAPIHono } from '@hono/zod-openapi';
import { NodeUnavailableError, VcsError } from '../../core/errors.ts';
import type { CodeRepository, PageVersion } from '../../core/updates.ts';
import { askAt, MINUTE_MS, newLog } from '../../test/devices.ts';
import { updatesOf } from '../../test/updates.ts';
import { createApi } from '../../api/app.ts';
import { listen } from '../../api/listen.ts';
import { repeat } from '../../app/background.ts';
import { installUpdates, updateRoutes } from './feature.ts';
import { CheckStoppedError } from './updates.ts';

const [FIRST, NEWER, NEWEST] = ['a', 'b', 'c'].map((digit) => digit.repeat(40)) as [string, string, string];
const HISTORY = [FIRST, NEWER, NEWEST];

vi.mock(import('../../app/background.ts'), { spy: true });

function pretendCode() {
  const world = { main: FIRST, changed_files: ['frontend/page.tsx'], isOffline: false };
  const code = {
    commit: vi.fn(() => Promise.resolve(FIRST)),
    runningCode: vi.fn(() => Promise.resolve({ commit: FIRST, changed: false })),
    hasRemote: vi.fn(() => Promise.resolve(true)),
    fetchMain: vi.fn<CodeRepository['fetchMain']>(() =>
      world.isOffline ? Promise.reject(new VcsError('no network')) : Promise.resolve(world.main),
    ),
    compareWithMain: vi.fn<CodeRepository['compareWithMain']>(({ commit, latest }) => {
      const missing = HISTORY.slice(HISTORY.indexOf(commit) + 1, HISTORY.indexOf(latest) + 1);
      const changed_files = missing.length === 0 ? [] : world.changed_files;
      const titled = missing.toReversed().map((each) => ({ commit: each, title: `Change ${each.slice(0, 1)}` }));
      return Promise.resolve({ ahead: 0, behind: missing.length, missing: titled, changed_files });
    }),
    hasFiles: vi.fn<CodeRepository['hasFiles']>(() => Promise.resolve(true)),
  };
  return { world, code };
}

async function apiOf(routes: OpenAPIHono | null) {
  const server = await listen(createApi({ startId: 'start', log: newLog(), routes: routes === null ? [] : [routes] }), 0);
  onTestFinished(() => server.close(0));
  return server.port;
}

it('a version at the tip of main is up to date only after a check', async () => {
  const { updates, clock } = await updatesOf(pretendCode().code);
  const before = { state: 'checking', commit: FIRST, short_commit: 'aaaaaaa', checked_at: null, keeps_running: false };
  expect(updates.status()).toMatchObject(before);

  await updates.checkIfDue();

  expect(updates.status()).toEqual({ ...updates.status(), state: 'up_to_date', commit: FIRST, checked_at: clock.now(), missing: [] });
});

it('a failed check replaces up to date, and is tried again sooner', async () => {
  const { world, code } = pretendCode();
  const { updates, clock, log } = await updatesOf(code);
  await updates.checkIfDue();
  const { checked_at } = updates.status();
  world.isOffline = true;

  clock.passedMs += 29 * MINUTE_MS;
  await updates.checkIfDue();
  expect(updates.status().state).toBe('up_to_date');
  clock.passedMs += MINUTE_MS;
  await updates.checkIfDue();
  expect(updates.status()).toMatchObject({ state: 'check_failed', checked_at });

  clock.passedMs += 4 * MINUTE_MS;
  await updates.checkIfDue();
  expect(code.fetchMain).toHaveBeenCalledTimes(2);
  clock.passedMs += MINUTE_MS;
  await updates.checkIfDue();
  expect(code.fetchMain).toHaveBeenCalledTimes(3);
  expect(log.warning.mock.calls).toEqual([['Nightdokk could not check for updates: no network']]);

  Object.assign(world, { isOffline: false, main: NEWER });
  clock.passedMs += 5 * MINUTE_MS;
  await updates.checkIfDue();
  expect(updates.status().state).toBe('behind');
});

it('a failed check keeps the commits known to be missing', async () => {
  const { world, code } = pretendCode();
  const { updates, clock } = await updatesOf(code);
  world.main = NEWER;
  await updates.checkIfDue();
  const known = updates.status();
  expect(known.missing).toHaveLength(1);
  world.isOffline = true;

  clock.passedMs += 30 * MINUTE_MS;
  await updates.checkIfDue();

  expect(updates.status()).toEqual({ ...known, state: 'check_failed' });
});

it('Nightdokk starts when the version cannot be read', async () => {
  const { code } = pretendCode();
  for (const given of [code, null]) {
    const { updates } = await updatesOf(given, { commit: null });
    await updates.checkIfDue();
    expect(updates.status()).toMatchObject({ state: 'unknown_version', commit: null });
    expect(updates.backendCommit).toBeNull();
    expect((await updates.checkNow()).state).toBe('unknown_version');
    const shown = await askAt(await apiOf(updateRoutes(updates)), '/api/updates');
    expect(JSON.parse(shown.text)).toMatchObject({ state: 'unknown_version', commit: null, short_commit: null, checked_at: null });
  }
  expect(code.hasRemote).not.toHaveBeenCalled();
});

it('no fetch starts after a stop', async () => {
  const { code } = pretendCode();
  const asked = Promise.withResolvers<undefined>();
  const answer = Promise.withResolvers<boolean>();
  code.hasRemote.mockImplementation(() => {
    asked.resolve(undefined);
    return answer.promise;
  });
  const { updates, clock, stopping } = await updatesOf(code);
  const running = updates.run(stopping.signal);
  await asked.promise;

  stopping.abort();
  answer.resolve(true);
  await running;

  expect(code.fetchMain).not.toHaveBeenCalled();
  clock.passedMs += 30 * MINUTE_MS;
  await updates.run(stopping.signal);
  expect(code.hasRemote).toHaveBeenCalledOnce();
});

it('a stop ends the fetch and waits for it', async () => {
  const { code } = pretendCode();
  const [fetching, aborted] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  const end = Promise.withResolvers<undefined>();
  code.fetchMain.mockImplementation(async (signal) => {
    fetching.resolve(undefined);
    signal.addEventListener('abort', () => aborted.resolve(undefined));
    await end.promise;
    throw new VcsError('git fetch was stopped');
  });
  const { updates, log, stopping } = await updatesOf(code);
  const ended = vi.fn();
  const running = updates.run(stopping.signal).then(ended);
  await fetching.promise;

  stopping.abort();
  await aborted.promise;
  await nextRound();
  expect(ended).not.toHaveBeenCalled();
  end.resolve(undefined);

  await running;
  expect(log.warning).not.toHaveBeenCalled();
});

it('the background job looks at once and then every 10 seconds', async () => {
  const { code } = pretendCode();
  const { updates, clock } = await updatesOf(code);
  const stopped = new AbortController();
  const fetches: number[] = [];
  const countFetches = () => fetches.push(code.fetchMain.mock.calls.length);
  vi.mocked(repeat).mockImplementationOnce(async (milliseconds, _, look) => {
    expect(milliseconds).toBe(10_000);
    countFetches();
    await look();
    countFetches();
    clock.passedMs += 30 * MINUTE_MS;
    await look();
    countFetches();
  });

  await updates.run(stopped.signal);

  expect(fetches).toEqual([1, 1, 2]);
});

it('a check on request does not wait for the next one and moves it', async () => {
  const { world, code } = pretendCode();
  const { updates, clock } = await updatesOf(code);
  await updates.checkIfDue();
  world.main = NEWER;
  clock.passedMs += 20 * MINUTE_MS;
  await updates.checkIfDue();
  expect(updates.status().state).toBe('up_to_date');

  const checked = await updates.checkNow();

  expect(checked).toMatchObject({ state: 'behind', behind: 1, checked_at: clock.now() });
  expect(updates.status()).toEqual(checked);
  world.main = NEWEST;
  clock.passedMs += 29 * MINUTE_MS;
  await updates.checkIfDue();
  expect(updates.status().behind).toBe(1);
  clock.passedMs += MINUTE_MS;
  await updates.checkIfDue();
  expect(updates.status().behind).toBe(2);
});

it('a check under way never replaces a newer result', async () => {
  const { world, code } = pretendCode();
  const [comparing, hold] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  const unchanged = { ahead: 0, behind: 0, missing: [], changed_files: [] };
  code.compareWithMain.mockImplementationOnce(async () => {
    comparing.resolve(undefined);
    await hold.promise;
    return unchanged;
  });
  const { updates } = await updatesOf(code);
  const background = updates.checkIfDue();
  await comparing.promise;
  world.main = NEWER;

  const pressed = updates.checkNow();
  await nextRound();
  hold.resolve(undefined);
  await background;

  expect([(await pressed).state, updates.status().state]).toEqual(['behind', 'behind']);
  expect(code.compareWithMain).toHaveBeenCalledTimes(2);
});

it.each(['hasRemote', 'runningCode', 'fetchMain', 'compareWithMain', 'hasFiles'] as const)(
  'a stop answers every request for a check at once when %s hangs, and starts no check that waited',
  async (step) => {
    const { world, code } = pretendCode();
    world.main = NEWER;
    const { updates, stopping } = await updatesOf(code);
    const [asked, goesOn] = [Promise.withResolvers<undefined>(), Promise.withResolvers<never>()];
    code[step].mockImplementation(() => {
      asked.resolve(undefined);
      return goesOn.promise;
    });
    const requests = [updates.checkNow(), updates.checkNow()];
    const answers = Promise.allSettled(requests);
    await asked.promise;
    const ended = vi.fn();

    stopping.abort();

    const stopped = { status: 'rejected', reason: new CheckStoppedError() };
    expect(await answers).toEqual([stopped, stopped]);
    const running = updates.run(stopping.signal).then(ended);
    await nextRound();
    expect(ended).not.toHaveBeenCalled();
    goesOn.reject(new VcsError('git was stopped'));
    await running;
    expect(code[step]).toHaveBeenCalledOnce();
  },
);

it('a check that a stop interrupts does not answer with the last result', async () => {
  const { code } = pretendCode();
  const { updates, stopping } = await updatesOf(code);
  expect((await updates.checkNow()).state).toBe('up_to_date');
  const port = await apiOf(updateRoutes(updates));
  stopping.abort();

  await expect(updates.checkNow()).rejects.toThrow(CheckStoppedError);

  const { status, text } = await askAt(port, '/api/updates/check', { method: 'POST' });
  expect([status, JSON.parse(text)]).toEqual([503, { detail: 'Nightdokk is stopping' }]);
  expect(code.fetchMain).toHaveBeenCalledOnce();
});

it('only a check fetches, and a page of another site cannot ask for one', async () => {
  const { world, code } = pretendCode();
  const { clock, log, stopping } = await updatesOf(null);
  const parts = { code, commit: FIRST, clock, log, startScripts: {}, pageVersion: null, stopping: stopping.signal };
  const { routes, jobs, updates } = installUpdates(parts);
  expect(jobs).toEqual([updates]);
  const port = await apiOf(routes);
  world.main = NEWER;
  const shown = async () => JSON.parse((await askAt(port, '/api/updates')).text) as { state: string };
  const check = (origin: string) => askAt(port, '/api/updates/check', { method: 'POST', headers: { Origin: origin } });

  expect([await shown(), await shown()]).toMatchObject([{ state: 'checking' }, { state: 'checking' }]);
  expect((await check('http://example.com')).status).toBe(403);
  expect(code.fetchMain).not.toHaveBeenCalled();

  const checked = await check(`http://127.0.0.1:${String(port)}`);
  expect(checked.status).toBe(200);
  expect(JSON.parse(checked.text)).toEqual({
    state: 'behind',
    commit: FIRST,
    short_commit: 'aaaaaaa',
    has_local_changes: false,
    ahead: 0,
    behind: 1,
    missing: [{ commit: NEWER, short_commit: 'bbbbbbb', title: 'Change b' }],
    brings: ['page'],
    keeps_running: false,
    checked_at: clock.now(),
  });
  expect(await shown()).toEqual(JSON.parse(checked.text));
});

it('after an update of only the page its version is compared with main', async () => {
  const { world, code } = pretendCode();
  let page: PageVersion | null = null;
  code.runningCode.mockResolvedValue({ commit: FIRST, changed: true });
  const { updates, clock } = await updatesOf(code, { startScripts: {}, pageVersion: () => page });
  world.main = NEWER;
  await updates.checkIfDue();
  expect(updates.status()).toMatchObject({ commit: FIRST, behind: 1, keeps_running: true, has_local_changes: true });

  page = { commit: NEWER, folder: '/page' };
  expect(updates.status()).toMatchObject({ commit: NEWER, short_commit: 'bbbbbbb', state: 'checking', has_local_changes: false });
  await updates.checkIfDue();
  expect(updates.status()).toMatchObject({ commit: NEWER, state: 'up_to_date', keeps_running: false });
  expect(updates.backendCommit).toBe(FIRST);

  Object.assign(world, { main: NEWEST, changed_files: ['backend/code.py', 'frontend/page.tsx'] });
  clock.passedMs += 30 * MINUTE_MS;
  await updates.checkIfDue();
  expect(updates.status()).toMatchObject({ behind: 1, brings: ['page', 'code'], keeps_running: false });
});

it('nothing is promised where every update restarts Nightdokk', async () => {
  const { world, code } = pretendCode();
  world.main = NEWER;
  const { updates } = await updatesOf(code, { startScripts: {} });
  await updates.checkIfDue();
  expect(updates.status()).toMatchObject({ brings: ['page'], keeps_running: false });
});

it('a version with commits of its own brings nothing, also when only its page differs', async () => {
  const { code } = pretendCode();
  code.compareWithMain.mockResolvedValue({ ahead: 1, behind: 0, missing: [], changed_files: ['frontend/page.tsx'] });
  const { updates } = await updatesOf(code, { startScripts: null, pageVersion: () => null });
  await updates.checkIfDue();
  expect(updates.status()).toMatchObject({ state: 'diverged', brings: [], keeps_running: false });
});

it('older scripts of npm start do not change what the update command will do', async () => {
  const { world, code } = pretendCode();
  const script = 'scripts/supervisor.mjs';
  const { updates, clock } = await updatesOf(code, { startScripts: { [script]: FIRST }, pageVersion: () => null });
  world.main = NEWER;
  code.hasFiles.mockResolvedValue(false);
  await updates.checkIfDue();
  expect(code.hasFiles).toHaveBeenCalledWith(NEWER, { [script]: FIRST });
  expect(updates.status()).toMatchObject({ brings: ['page', 'start_scripts'], keeps_running: true });

  world.changed_files = [script, 'frontend/page.tsx'];
  code.hasFiles.mockResolvedValue(true);
  clock.passedMs += 30 * MINUTE_MS;
  await updates.checkIfDue();
  expect(updates.status()).toMatchObject({ brings: ['page'], keeps_running: false });
});

it('the version that runs stays the one of the start, also when the executor answers late and the folder has newer code', async () => {
  const { code } = pretendCode();
  const { updates, clock, log } = await updatesOf(code);
  code.runningCode.mockRejectedValueOnce(new NodeUnavailableError()).mockResolvedValue({ commit: NEWER, changed: true });

  await updates.checkIfDue();
  expect(updates.status()).toMatchObject({ state: 'check_failed', commit: FIRST });
  expect(log.warning).toHaveBeenCalledOnce();

  clock.passedMs += 5 * MINUTE_MS;
  await updates.checkIfDue();
  expect(updates.status()).toMatchObject({ state: 'up_to_date', commit: FIRST, has_local_changes: false });
  expect(updates.backendCommit).toBe(FIRST);
});

it('local changes are read again until the folder has the version that runs', async () => {
  const { code } = pretendCode();
  const { updates, clock } = await updatesOf(code);
  code.runningCode.mockResolvedValueOnce({ commit: NEWER, changed: false }).mockResolvedValue({ commit: FIRST, changed: true });
  await updates.checkIfDue();
  expect(updates.status()).toMatchObject({ state: 'up_to_date', has_local_changes: false });
  clock.passedMs += 30 * MINUTE_MS;
  await updates.checkIfDue();
  expect(updates.status()).toMatchObject({ state: 'local_changes', commit: FIRST, has_local_changes: true });
});

it('local changes are known after the first check', async () => {
  const { code } = pretendCode();
  const { updates, clock } = await updatesOf(code);
  code.runningCode.mockResolvedValue({ commit: FIRST, changed: true });
  for (let check = 0; check < 2; check += 1) {
    await updates.checkIfDue();
    expect(updates.status()).toMatchObject({ state: 'local_changes', has_local_changes: true });
    clock.passedMs += 30 * MINUTE_MS;
  }
  expect(code.runningCode).toHaveBeenCalledOnce();
});

it('a stop waits 10 seconds for a check that does not end', async () => {
  const { code } = pretendCode();
  const comparing = Promise.withResolvers<undefined>();
  code.compareWithMain.mockImplementation(() => {
    comparing.resolve(undefined);
    return new Promise(() => undefined);
  });
  const { updates, stopping } = await updatesOf(code);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const ended = vi.fn();
  const running = updates.run(stopping.signal).then(ended);
  await comparing.promise;
  stopping.abort();
  await vi.advanceTimersByTimeAsync(9999);
  expect(ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await running;
});
