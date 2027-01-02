import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { newLog, pretendClock } from '../../test/devices.ts';
import { visitorAt, writePages } from '../../test/remoteAccess.ts';
import { temporaryFolder } from '../../test/storedSession.ts';
import { askForLink, type LinkRequests, type PrototypeShare, sharePrototype } from './feature.ts';

afterEach(() => vi.restoreAllMocks());

const LINK = /^http:\/\/127\.0\.0\.1:\d+\/connect\/[\w-]{43}$/;
const REFUSED_CONNECTION = { code: 'ECONNREFUSED' };

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

function linkRequests() {
  let answer: (() => string) | null = null;
  const removed = vi.fn();
  const links: LinkRequests = {
    ask: () => Promise.resolve(answer?.() ?? null),
    open: (newLink) => {
      answer = newLink;
      return Promise.resolve({ close: () => (answer = null) });
    },
    remove: removed,
  };
  return { links, removed };
}

async function startSharing() {
  const folder = temporaryFolder();
  const site = writePages(path.join(folder, 'site'), { 'index.html': 'the prototype' });
  writePages(folder, { 'site-outside': 'private' });
  const share: PrototypeShare = { site, address: '127.0.0.1', clock: pretendClock(), log: newLog() };
  const { links, removed } = linkRequests();
  const open = Promise.withResolvers<() => void>();
  const ended = sharePrototype(share, links, open.resolve);
  const parentStops = await open.promise;
  const stop = (): Promise<number> => {
    parentStops();
    return ended;
  };
  onTestFinished(async () => {
    await stop();
  });
  const newLink = async () => visitorAt((await links.ask()) ?? '');
  const connect = async () => {
    const visitor = await newLink();
    const { headers } = await visitor.ask('POST', visitor.link);
    return visitorAt(visitor.url, headers['set-cookie']?.[0]?.split(';')[0]);
  };
  return { share, links, removed, stop, newLink, connect };
}

it('each link opens the prototype on one device', async () => {
  const { newLink } = await startSharing();
  const visitors = [await newLink(), await newLink()];
  expect((await visitors[0]?.get('/'))?.status).toBe(403);

  for (const visitor of visitors) {
    const { status, headers } = await visitor.ask('POST', visitor.link);
    expect(status).toBe(303);
    const tablet = visitorAt(visitor.url, headers['set-cookie']?.[0]?.split(';')[0]);
    expect(tablet.cookie.split('=')[0]).toBe(`nightdokk-prototype-${String(visitor.port)}`);
    expect(await tablet.get('/')).toMatchObject({ status: 200, text: 'the prototype' });
    expect((await visitor.ask('POST', visitor.link)).status).toBe(403);
  }
});

it('a connected device reaches only the files of the prototype', async () => {
  const tablet = await (await startSharing()).connect();

  for (const where of ['/api/health', '/docs', '/openapi.json', '/gallery.html', '/..%2fsite-outside']) {
    expect((await tablet.get(where)).status).toBe(404);
  }
  expect((await tablet.get('/../site-outside')).text).not.toContain('private');
  expect((await tablet.get('/')).status).toBe(200);
});

it('stopping ends the access', async () => {
  const { links, removed, newLink, stop } = await startSharing();
  const visitor = await newLink();

  expect(await stop()).toBe(0);

  await expect(visitor.get('/')).rejects.toMatchObject(REFUSED_CONNECTION);
  expect(removed).toHaveBeenCalledOnce();
  expect(await askForLink(links)).toBe(1);
  expect(console.error).toHaveBeenLastCalledWith('The prototype is not shared. Run npm run prototype:share first.');
});

it('the first link and every other one is printed', async () => {
  const { links } = await startSharing();
  const [shown] = vi.mocked(console.log).mock.calls[0] as [string];
  const first = visitorAt(shown.match(/http:\S+/)?.[0] ?? '');
  expect(first.url).toMatch(LINK);
  expect((await first.get(first.link)).status).toBe(200);

  expect(await askForLink(links)).toBe(0);

  const [other] = vi.mocked(console.log).mock.lastCall as [string];
  expect(other).toMatch(LINK);
  expect(other).not.toBe(first.url);
});

it('a second share of the same worktree leaves the first running', async () => {
  const { share, links, newLink } = await startSharing();

  expect(await sharePrototype(share, links, () => undefined)).toBe(1);

  const visitor = await newLink();
  expect((await visitor.get(visitor.link)).status).toBe(200);
});

it('a share that cannot answer link requests closes its port and fails', async () => {
  const { links } = linkRequests();
  const share: PrototypeShare = { site: temporaryFolder(), address: '127.0.0.1', clock: pretendClock(), log: newLog() };
  let url = '';
  const open: LinkRequests['open'] = (newLink) => {
    url = newLink();
    return Promise.reject(new Error('no socket'));
  };

  await expect(sharePrototype(share, { ...links, open }, () => undefined)).rejects.toThrow('no socket');

  await expect(visitorAt(url).get('/')).rejects.toMatchObject(REFUSED_CONNECTION);
});

it('a prototype whose folder is gone is not shared', async () => {
  const { links } = linkRequests();
  const site = path.join(temporaryFolder(), 'gone');

  const shared = sharePrototype({ site, address: '127.0.0.1', clock: pretendClock(), log: newLog() }, links, () => undefined);

  await expect(shared).rejects.toThrow('not there');
  expect(console.log).not.toHaveBeenCalled();
});

const SHARE = `
import { sharePrototype } from ${JSON.stringify(new URL('feature.ts', import.meta.url).href)};
const links = { ask: async () => null, open: async () => ({ close() {} }), remove: () => console.log('links removed') };
const share = { site: process.argv[1], address: '127.0.0.1', clock: { now: () => new Date().toISOString() }, log: console };
process.exit(await sharePrototype(share, links, (stop) => process.stdin.resume().once('end', stop)));
`;

it.each(['ctrl-c', 'parent'])('the command ends without an error: %s', async (ending) => {
  const args = ['--input-type=module', '--eval', SHARE, temporaryFolder()];
  const command = spawn(process.execPath, args, { cwd: fileURLToPath(new URL('.', import.meta.url)), stdio: 'pipe' });
  onTestFinished(() => void command.kill('SIGKILL'));
  const [errors, exited] = [text(command.stderr), once(command, 'exit')];
  let shown = '';
  const opened = Promise.withResolvers<undefined>();
  command.stdout.on('data', (chunk: Buffer) => {
    shown += chunk.toString();
    if (shown.includes('stop this command')) opened.resolve(undefined);
  });
  await opened.promise;

  if (ending === 'ctrl-c') command.kill('SIGINT');
  else command.stdin.end();

  expect(await exited).toEqual([0, null]);
  expect(await errors).toBe('');
  expect(shown).toContain('links removed');
});
