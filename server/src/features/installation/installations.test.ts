import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { createApi } from '../../api/app.ts';
import { listen } from '../../api/listen.ts';
import { NodeUnavailableError, VcsError } from '../../core/errors.ts';
import { type Ask, askAt, newLog, openGate } from '../../test/devices.ts';
import { git, startedNode, withoutOwnGitSettings } from '../../test/realExecutor.ts';
import { NOW } from '../../test/samples.ts';
import { temporaryFolder } from '../../test/storedSession.ts';
import { shellCommand } from '../../test/updateCommand.ts';
import { commitTitled } from '../../test/updates.ts';
import type { UpdateStatus } from '../updates/models.ts';
import { installationRoutes } from './feature.ts';
import { type InstallationParts, Installations, type UpdateCommand } from './installations.ts';
import type { Installation } from './models.ts';

const [OLD, NEW] = ['a'.repeat(40), 'b'.repeat(40)] as const;
const INSTALL = '/api/updates/installation';
const FINISHED = '2026-01-02T10:00:00.000Z';
const BEHIND: UpdateStatus = {
  state: 'behind',
  commit: OLD,
  short_commit: 'aaaaaaa',
  has_local_changes: false,
  ahead: 0,
  behind: 1,
  missing: [],
  brings: [],
  keeps_running: false,
  checked_at: NOW,
};

interface SavedVersion {
  commit: string | null;
  folder?: string;
  installedAt?: string;
}

function pretendCommand() {
  const answer = {
    update: null as object | null,
    commandRuns: true,
    supervised: true,
    startAgain: false as boolean | null,
    current: null as SavedVersion | null,
    previous: null as SavedVersion | null,
  };
  const now = (phase: string, more: object = {}): void => {
    answer.update = { id: 'one', phase, ...more };
  };
  const command = {
    status: vi.fn<UpdateCommand['status']>(() => Promise.resolve(JSON.stringify(answer))),
    start: vi.fn<UpdateCommand['start']>(() => {
      now('preparing', { step: 'starting' });
      return Promise.resolve(null);
    }),
  };
  return { ...command, answer, now };
}

const noCode = () => ({ compareWithMain: () => Promise.reject(new VcsError('no such commit')) });

function partsOf(command: UpdateCommand | null, version: Partial<UpdateStatus> = {}): InstallationParts {
  const shown = { ...BEHIND, ...version };
  return {
    command,
    commit: shown.commit,
    commitOfFolder: () => Promise.resolve(shown.commit ?? ''),
    version: () => shown,
    isImageOld: () => Promise.resolve(false),
    isTheCheckout: false,
    codeIn: noCode,
  };
}

const statusOf = (command: UpdateCommand | null, version: Partial<UpdateStatus> = {}): Promise<Installation> =>
  new Installations(partsOf(command, version)).status();

const apiOf = (parts: InstallationParts) =>
  createApi({ startId: 'start', log: newLog(), routes: [installationRoutes(new Installations(parts))] });

async function pageOf(parts: InstallationParts) {
  const server = await listen(apiOf(parts), 0);
  onTestFinished(() => server.close(0));
  const ask = async (method: string, where = INSTALL, given: Ask = {}) => {
    const { status, text } = await askAt(server.port, where, { ...given, method });
    return { status, body: JSON.parse(text) as Partial<Installation> & { detail?: string } };
  };
  return { port: server.port, ask, get: () => ask('GET'), press: () => ask('POST') };
}

it('an update shows its steps and is not started again', async () => {
  const command = pretendCommand();
  const page = await pageOf(partsOf(command));
  expect(await page.get()).toEqual({
    status: 200,
    body: {
      phase: 'none',
      step: null,
      short_commit: null,
      problem: null,
      blocked: null,
      running_commit: OLD,
      start_again: false,
      run: null,
      image_command: null,
      last_update: null,
      never_updated: true,
    },
  });

  expect(await page.press()).toMatchObject({ status: 202, body: { phase: 'preparing', step: 'starting', run: 'one' } });
  expect(command.start).toHaveBeenCalledExactlyOnceWith(OLD);

  command.now('preparing', { step: 'downloading' });
  expect((await page.press()).body.step).toBe('downloading');
  for (const [phase, commit] of [
    ['ready', OLD],
    ['trying', NEW],
  ] as const) {
    command.now(phase, { to: { commit: NEW } });
    const shown = await new Installations(partsOf(command, { commit })).start();
    expect(shown).toMatchObject({ phase: 'switching', short_commit: 'bbbbbbb' });
  }
  expect(command.start).toHaveBeenCalledOnce();
});

it.each([
  ['ready', OLD, {}, 'switching'],
  ['ready', OLD, { commandRuns: false }, 'stuck'],
  ['ready', OLD, { supervised: false }, 'stuck'],
  ['trying', NEW, { commandRuns: false }, 'switching'],
  ['trying', NEW, { supervised: false }, 'stuck'],
  ['trying', OLD, { commandRuns: false }, 'switching'],
  ['trying', OLD, { supervised: false }, 'stuck'],
])('a switch that nobody continues is shown as stuck: %s at %.1s, %o', async (phase, commit, goesOn, shown) => {
  const command = pretendCommand();
  command.now(phase, { to: { commit: NEW } });
  Object.assign(command.answer, goesOn);

  const installation = await statusOf(command, { commit });

  expect(installation).toMatchObject({ phase: shown, running_commit: commit, short_commit: 'bbbbbbb' });
  if (shown === 'stuck') expect(installation.problem).toContain('npm start');
  else expect(installation.problem).toBeNull();
});

it.each([
  [false, 'npm run image:build'],
  [true, 'npm run image:build -- --here'],
])('the page names the command for an old image until it is built: %s', async (isTheCheckout, build) => {
  const isImageOld = vi.fn(() => Promise.resolve(false)).mockResolvedValueOnce(true);
  const installations = new Installations({ ...partsOf(pretendCommand()), isImageOld, isTheCheckout });

  expect((await installations.status()).image_command).toBe(build);
  expect((await installations.status()).image_command).toBeNull();
});

it.each([
  ['without npm start', null, OLD],
  ['with other code', pretendCommand(), NEW],
])('a page that asks for a restart does not ask for an image yet: %s', async (_, command, folder) => {
  const isImageOld = () => Promise.resolve(true);
  const parts = { ...partsOf(command), commitOfFolder: () => Promise.resolve(folder), isImageOld, isTheCheckout: true };

  const shown = await new Installations(parts).status();

  expect(shown.blocked).toContain('run npm start');
  expect([shown.image_command, shown.never_updated]).toEqual([null, false]);
});

it('a page cannot start an update over a stuck one', async () => {
  const command = pretendCommand();
  command.now('trying', { to: { commit: NEW } });
  command.answer.supervised = false;
  const page = await pageOf(partsOf(command));

  expect(await page.press()).toEqual({ status: 409, body: { detail: 'An update is not finished.' } });

  expect(command.start).not.toHaveBeenCalled();
  const { body } = await page.get();
  expect(body.blocked).toBe('An update is not finished.');
  expect(body.problem).toContain('npm run update in a terminal');
});

it('success is shown only by the new version', async () => {
  const command = pretendCommand();
  command.now('done', { to: { commit: NEW } });

  expect(await statusOf(command, { commit: NEW })).toMatchObject({ phase: 'done', short_commit: 'bbbbbbb', start_again: false });
  for (const startAgain of [null, true]) {
    command.answer.startAgain = startAgain;
    expect((await statusOf(command, { commit: NEW })).start_again).toBe(true);
  }
  expect(await statusOf(command)).toMatchObject({ phase: 'none', start_again: false });
});

async function updated() {
  withoutOwnGitSettings();
  const folder = temporaryFolder();
  git(folder, 'init', '--quiet', '-b', 'main');
  const [before = '', , after = ''] = ['before', 'one', 'two', 'not installed yet'].map((title) => commitTitled(folder, title));
  const command = pretendCommand();
  const versions = { previous: { commit: before, folder: '/gone' }, current: { commit: after, folder } };
  Object.assign(command.answer, versions);
  command.now('done', { to: { commit: after }, finishedAt: FINISHED });
  const codeIn = vi.fn((await startedNode()).codeIn);
  const parts = { ...partsOf(command, { commit: after }), codeIn };
  const lastUpdate = async () => (await new Installations(parts).status()).last_update;
  return { command, answer: command.answer, versions, codeIn, parts, lastUpdate };
}

it('the commits of the last update stay after a later update failed', async () => {
  const { command, answer, versions, lastUpdate } = await updated();
  const shown = await lastUpdate();
  expect(shown).toMatchObject({ finished_at: FINISHED, count: 2, commits: [{ title: 'two' }, { title: 'one' }] });

  command.now('failed', { problem: 'no network', finishedAt: '2026-01-05T10:00:00Z' });
  answer.current = { ...versions.current, installedAt: FINISHED };
  expect(await lastUpdate()).toEqual(shown);

  answer.current = versions.current;
  expect(await lastUpdate()).toEqual({ ...shown, finished_at: null });
});

it('the commits of an update are read from Git once', async () => {
  const { command, parts, codeIn } = await updated();
  const installations = new Installations(parts);

  const { last_update: first } = await installations.status();
  expect(first?.count).toBe(2);
  expect((await installations.status()).last_update).toEqual(first);
  expect(codeIn).toHaveBeenCalledOnce();

  command.now('failed', { to: { commit: NEW } });
  expect((await installations.status()).last_update).toEqual({ ...first, finished_at: null });
  expect(codeIn).toHaveBeenCalledTimes(2);
});

it('the time of an update is shown also without its commits', async () => {
  const { answer, versions, parts, codeIn, lastUpdate } = await updated();
  const withoutCommits = { finished_at: FINISHED, count: 0, commits: [] };
  for (const commit of [OLD, null]) {
    answer.previous = { ...versions.previous, commit };
    expect(await lastUpdate()).toEqual(withoutCommits);
  }

  answer.previous = versions.previous;
  const installations = new Installations(parts);
  codeIn.mockReturnValueOnce({ ...codeIn(''), compareWithMain: () => Promise.reject(new NodeUnavailableError()) });
  expect((await installations.status()).last_update).toEqual(withoutCommits);
  expect((await installations.status()).last_update?.count).toBe(2);
});

it('the last update is unknown for a version that no update installed', async () => {
  const command = pretendCommand();
  const previous = { commit: OLD, folder: '/gone' };
  const current = { commit: NEW, folder: '/installed' };
  const shown = async (versions: Partial<typeof command.answer>, commit: string = NEW) => {
    Object.assign(command.answer, { previous: null, current: null }, versions);
    const { last_update, never_updated } = await statusOf(command, { commit });
    return [last_update?.count, never_updated];
  };
  expect(await shown({ previous, current })).toEqual([0, false]);
  expect(await shown({ previous, current }, OLD)).toEqual([undefined, false]);
  expect(await shown({})).toEqual([undefined, true]);
  expect(await shown({ previous })).toEqual([undefined, false]);
  expect(await shown({ current })).toEqual([undefined, false]);
  expect(await shown({ previous, current: { commit: NEW } })).toEqual([undefined, false]);
  expect((await statusOf(null)).never_updated).toBe(false);
});

it('after an update of only the page the server still answers for its own folder', async () => {
  const command = pretendCommand();
  command.now('done', { to: { commit: NEW } });
  const parts = { ...partsOf(command), version: () => ({ ...BEHIND, commit: NEW, short_commit: 'bbbbbbb' }) };
  const installations = new Installations(parts);

  expect(await installations.status()).toMatchObject({ phase: 'done', running_commit: NEW, blocked: null });
  expect((await installations.start()).phase).toBe('preparing');
  expect(command.start).toHaveBeenCalledWith(OLD);
});

it('a page that is shown while the state is read is not taken for no update', async () => {
  const command = pretendCommand();
  command.now('done', { to: { commit: NEW } });
  let commit: string = OLD;
  const status = () => {
    commit = NEW;
    return command.status();
  };
  const parts = { ...partsOf({ ...command, status }), version: () => ({ ...BEHIND, commit }) };

  expect(await new Installations(parts).status()).toMatchObject({ phase: 'done', running_commit: NEW });
});

it('an update with nothing to install says so only for the running version', async () => {
  const command = pretendCommand();
  command.now('already_running', { to: { commit: NEW } });

  const shown = await statusOf(command, { commit: NEW });
  expect(shown).toMatchObject({ phase: 'already_running', short_commit: 'bbbbbbb', start_again: false });
  expect((await statusOf(command)).phase).toBe('none');
});

it.each([[{}], [{ to: { commit: NEW } }]])('a failed update shows its reason and can be tried again: %o', async (more) => {
  const command = pretendCommand();
  command.now('failed', { problem: 'no network', ...more });
  const page = await pageOf(partsOf(command));
  expect((await page.get()).body).toMatchObject({ phase: 'failed', problem: 'no network', run: 'one' });

  expect((await page.press()).body.phase).toBe('preparing');
});

it('an update under way is shown without a reason not to start', async () => {
  const command = pretendCommand();
  command.now('preparing', { step: 'downloading' });
  const page = await pageOf(partsOf(command, { checked_at: null, state: 'checking' }));

  expect((await page.get()).body.blocked).toBeNull();
  expect((await page.press()).status).toBe(202);
});

it('a press that loses to a terminal shows the update of the terminal', async () => {
  const command = pretendCommand();
  command.start.mockImplementation(() => {
    command.now('preparing', { step: 'downloading' });
    return Promise.resolve('Another update is already running');
  });

  expect((await new Installations(partsOf(command)).start()).step).toBe('downloading');
});

it('an update that did not begin says why', async () => {
  const command = pretendCommand();
  command.start.mockResolvedValue('disk is full');

  expect(await (await pageOf(partsOf(command))).press()).toEqual({ status: 409, body: { detail: 'disk is full' } });
});

it.each([
  [{ commit: null, state: 'unknown_version' }, 'cannot read which commit'],
  [{ checked_at: null, state: 'checking' }, 'is comparing'],
  [{ checked_at: null, state: 'check_failed' }, 'could not be compared'],
  [{ ahead: 1, state: 'diverged' }, 'commits that main does not have'],
] as const)('a version that cannot be updated says why: %o', async (version, reason) => {
  const command = pretendCommand();
  const page = await pageOf(partsOf(command, version));

  expect((await page.get()).body.blocked).toContain(reason);
  const refused = await page.press();
  expect(refused.status).toBe(409);
  expect(refused.body.detail).toContain(reason);
  expect(command.start).not.toHaveBeenCalled();
});

it('a folder with other code than the running version runs nothing', async () => {
  const folder = temporaryFolder();
  const said = path.join(folder, 'arguments');
  const commitOfFolder = vi.fn(() => Promise.resolve<string>(NEW));
  const page = await pageOf({ ...partsOf(shellCommand(folder, `echo "$@" >> '${said}'`)), commitOfFolder });

  const [refused, shown] = [await page.press(), await page.get()];
  expect([refused.status, shown.body.running_commit]).toEqual([409, OLD]);
  expect(refused.body.detail).toContain('run npm start');
  expect(shown.body.blocked).toBe(refused.body.detail);

  for (const error of [new VcsError('no git'), new NodeUnavailableError()]) {
    commitOfFolder.mockRejectedValue(error);
    expect([await page.get(), await page.press()]).toEqual([
      { status: 503, body: { detail: error.message } },
      { status: 503, body: { detail: error.message } },
    ]);
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the folder of this test
  expect(existsSync(said)).toBe(false);
});

it('nothing runs while the running commit is unknown', async () => {
  const command = pretendCommand();
  for (const unknown of [{ commit: null }, { commitOfFolder: null }]) {
    const page = await pageOf({ ...partsOf(command), ...unknown });
    expect((await page.get()).body.blocked).toBe('Nightdokk cannot read which commit it runs from.');
    expect((await page.press()).status).toBe(409);
  }
  expect([command.status.mock.calls, command.start.mock.calls]).toEqual([[], []]);
});

it.each([
  [[OLD, NEW], 409, 0],
  [[OLD, OLD, NEW], 202, 1],
])('the folder is compared before every launch: %#', async (commits, status, starts) => {
  const command = pretendCommand();
  const left = [...commits];
  const page = await pageOf({ ...partsOf(command), commitOfFolder: () => Promise.resolve(left.shift() ?? '') });

  const pressed = await page.press();

  expect([pressed.status, command.start.mock.calls.length]).toEqual([status, starts]);
  expect(pressed.body.detail ?? pressed.body.blocked).toContain('other code');
});

it('a version that was the newest at the last check can be updated', async () => {
  const command = pretendCommand();

  const pressed = await new Installations(partsOf(command, { behind: 0, state: 'up_to_date' })).start();

  expect(pressed.phase).toBe('preparing');
  expect(command.start).toHaveBeenCalledOnce();
});

it('only a Nightdokk that npm start runs updates itself', async () => {
  const page = await pageOf(partsOf(null));
  expect((await page.get()).body.blocked).toContain('npm start');
  expect((await page.press()).status).toBe(409);
});

it.each(['not JSON', '{}', '{"update":{}}'])('a state that cannot be read starts nothing: %s', async (text) => {
  const command = pretendCommand();
  command.status.mockResolvedValue(text);
  const page = await pageOf(partsOf(command));

  const answer = { status: 503, body: { detail: 'npm run update -- --status printed something else' } };
  expect([await page.get(), await page.press()]).toEqual([answer, answer]);
  expect(command.start).not.toHaveBeenCalled();
});

it.each<Record<string, string>>([{ Origin: 'http://example.com' }, { Host: 'example.com' }, { Origin: 'http://localhost:1' }])(
  'another site in the browser cannot start an update: %o',
  async (headers) => {
    const command = pretendCommand();
    const { port, ask } = await pageOf(partsOf(command));

    expect((await ask('POST', INSTALL, { headers })).status).toBe(403);
    expect(command.start).not.toHaveBeenCalled();

    expect((await ask('POST', INSTALL, { headers: { Origin: `http://127.0.0.1:${String(port)}` } })).status).toBe(202);
  },
);

it('only a connected device of the network starts an update', async () => {
  const command = pretendCommand();
  const { ask, origin, connect } = await openGate(apiOf(partsOf(command)));

  expect((await ask(INSTALL, { method: 'POST', headers: { Origin: origin } })).status).toBe(403);
  expect(command.start).not.toHaveBeenCalled();

  const headers = { Origin: origin, Cookie: await connect() };
  expect((await ask(INSTALL, { method: 'POST', headers })).status).toBe(202);
  expect(command.start).toHaveBeenCalledOnce();
});

it('the request cannot choose what is installed', async () => {
  const folder = temporaryFolder();
  const said = path.join(folder, 'arguments');
  const status = JSON.stringify({ update: null, commandRuns: false, supervised: true, startAgain: false });
  const page = await pageOf(partsOf(shellCommand(folder, `echo "$@" >> '${said}'; echo '${status}'`)));
  const chosen = { to: NEW, remote: 'https://example.com/other.git' };
  const headers = { 'Content-Type': 'application/json' };

  const pressed = await page.ask('POST', `${INSTALL}?${new URLSearchParams(chosen).toString()}`, { headers, body: JSON.stringify(chosen) });

  expect(pressed.status).toBe(202);
  const command = 'scripts/run.mjs update --here';
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the folder of this test
  expect(readFileSync(said, 'utf8')).toBe(`${command} --status\n${command} --running ${OLD}\n${command} --status\n`);
});
