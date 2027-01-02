import { once } from 'node:events';
import { type AddressInfo, createServer } from 'node:net';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { NoHomeNetworkError } from '../features/network-site/homeAddress.ts';
import { LinkSocket } from '../features/prototype-link/linkSocket.ts';
import { newLog, pretendClock } from '../test/devices.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { prototypeLinkCommand } from './prototypeLink.ts';

beforeEach(() => {
  for (const name of ['log', 'error'] as const) vi.spyOn(console, name).mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const lastError = () => String(vi.mocked(console.error).mock.lastCall?.[0]);

function command() {
  const folder = temporaryFolder();
  const links = path.join(folder, 'links.sock');
  const address = vi.fn(() => Promise.resolve('127.0.0.1'));
  const run = (...args: string[]) => prototypeLinkCommand(args, { clock: pretendClock(), log: newLog(), address });
  const shareElsewhere = async () => {
    const socket = new LinkSocket(links);
    const requests = await socket.open(() => 'http://another-link');
    onTestFinished(() => requests.close());
  };
  return { folder, links, address, run, shareElsewhere };
}

it('another link is asked for at the socket of the worktree', async () => {
  const { links, address, run, shareElsewhere } = command();
  expect(await run('--links', links)).toBe(1);
  expect(lastError()).toContain('The prototype is not shared');
  await shareElsewhere();
  expect(await run('--links', links)).toBe(0);
  expect(console.log).toHaveBeenCalledExactlyOnceWith('http://another-link');
  expect(address).not.toHaveBeenCalled();
});

it('with a site the prototype is shared, once for each worktree', async () => {
  const { folder, links, run, shareElsewhere } = command();
  await expect(run('--links', links, '--site', path.join(folder, 'gone'))).rejects.toThrow('not there');
  await shareElsewhere();
  expect(await run('--links', links, '--site', folder)).toBe(1);
  expect(lastError()).toContain('This worktree already shares its prototype');
});

it('without a home network the prototype is not shared', async () => {
  const { folder, links, address, run } = command();
  address.mockRejectedValueOnce(new NoHomeNetworkError('This computer is not connected to a network'));
  expect(await run('--links', links, '--site', folder)).toBe(1);
  expect(lastError()).toBe('Cannot share the prototype. This computer is not connected to a network.');
  address.mockRejectedValueOnce(new Error('broken'));
  await expect(run('--links', links, '--site', folder)).rejects.toThrow('broken');
});

it.each([
  [[], '--links needs a file'],
  [['--links'], "'--links <value>' argument missing"],
  [['--links', 'x', '--wrong'], "Unknown option '--wrong'"],
  [['--link', 'x'], "Unknown option '--link'"],
  [['--help'], "Unknown option '--help'"],
])('a wrong use of the command says what it needs: %j', async (args, problem) => {
  const { address, run } = command();
  expect(await run(...args)).toBe(2);
  expect(lastError()).toMatch(/^Usage: prototype-link --links /);
  expect(lastError()).toContain(problem);
  expect(address).not.toHaveBeenCalled();
});

it('the socket is a file, also when its name could be a port', async () => {
  const { run } = command();
  const other = createServer((client) => client.end('an answer of another program'));
  onTestFinished(() => void other.close());
  await once(other.listen(0, 'localhost'), 'listening');
  const { port } = other.address() as AddressInfo;
  for (const links of [String(port), '']) {
    expect(await run('--links', links)).toBe(1);
    expect(lastError()).toContain('The prototype is not shared');
  }
});
