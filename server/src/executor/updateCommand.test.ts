import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { expect, it, onTestFinished, vi } from 'vitest';
import { UpdateCommandError } from '../core/errors.ts';
import { readJson } from '../core/model.ts';
import { CommandStatus } from '../features/installation/models.ts';
import { EXECUTOR_PROGRAM } from '../test/executorProgram.ts';
import { git } from '../test/realExecutor.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { shellCommand } from '../test/updateCommand.ts';
import { NodeUpdateCommand } from './updateCommand.ts';

vi.mock(import('node:child_process'), { spy: true });

const OLD = 'a'.repeat(40);
const REPOSITORY = path.join(import.meta.dirname, '../../..');

function savedPid(file: string): number {
  const pid = Number(readFileSync(file, 'utf8'));
  expect(pid).toBeGreaterThan(1);
  return pid;
}

const leftOutputs = (): string[] => readdirSync(tmpdir()).filter((name) => name.startsWith('nightdokk-update-'));

it('a long state is read to its end', async () => {
  const code = temporaryFolder();
  mkdirSync(path.join(code, 'scripts'));
  writeFileSync(path.join(code, 'scripts/run.mjs'), "console.log('x'.repeat(1_000_000)); process.exit(0);");

  const said = await new NodeUpdateCommand({ node: process.execPath, code }).status();

  expect(said.trim()).toHaveLength(1_000_000);
});

it('a broken byte in the state is shown as a replacement character', async () => {
  const state = '{"update":{"phase":"failed","problem":"a\\377b"},"commandRuns":false,"supervised":true,"startAgain":null}';
  const said = await shellCommand(temporaryFolder(), `printf '${state}'`).status();
  expect(readJson(CommandStatus, said).update?.problem).toBe('a�b');
});

it('the update runs in a session of its own, with the code and commit that run', async () => {
  const folder = temporaryFolder();
  const said = path.join(folder, 'said');
  const script = `echo "$$ $PWD $NODE_NO_WARNINGS $@" > '${said}'; echo started; exec sleep 60`;

  expect(await shellCommand(folder, script).start(OLD)).toBeNull();

  const [pid = '', ...rest] = readFileSync(said, 'utf8').trim().split(' ');
  onTestFinished(() => void process.kill(-Number(pid), 'SIGKILL'));
  expect(rest).toEqual([folder, '1', 'scripts/run.mjs', 'update', '--here', '--running', OLD]);
  const sessionOf = execFileSync(EXECUTOR_PROGRAM.python, ['-c', 'import os, sys; print(os.getsid(int(sys.argv[1])))', pid], {
    encoding: 'utf8',
  });
  expect(sessionOf.trim()).toBe(pid);
});

it('the update goes on after the server that started it has ended', async () => {
  const code = temporaryFolder();
  const waiting = createServer();
  waiting.listen(0, '127.0.0.1');
  await once(waiting, 'listening');
  onTestFinished(() => void waiting.close());
  const { port } = waiting.address() as { port: number };
  const update = `
    const socket = require('node:net').connect(${String(port)}, '127.0.0.1');
    socket.once('data', () => {
      console.log('a later step');
      console.error('a later problem');
      setImmediate(() => socket.end('still here'));
    });
    console.log('started');
  `;
  mkdirSync(path.join(code, 'scripts'));
  writeFileSync(
    path.join(code, 'scripts/run.mjs'),
    `import { createRequire } from 'node:module';\nconst require = createRequire('/');${update}`,
  );
  const connected = once(waiting, 'connection') as Promise<[Socket]>;

  const owner = spawn(process.execPath, [path.join(import.meta.dirname, '../test/updateOwner.ts'), code], { stdio: 'inherit' });
  expect(await once(owner, 'exit')).toEqual([0, null]);

  const [socket] = await connected;
  socket.write('the server has ended');
  expect(await text(socket)).toBe('still here');
});

it.each([
  ["echo ' disk is full ' >&2; exit 1", 'disk is full'],
  ['exit 3', 'The update did not begin'],
])('a command that ends before it begins gives its reason: %s', async (script, problem) => {
  const command = shellCommand(temporaryFolder(), script);

  expect(await command.start(OLD)).toBe(problem);
  await expect(command.status()).rejects.toThrow(/^The state of the update cannot be read: the command ended with exit code [13]$/);
});

it('a command that a signal ends has no state', async () => {
  const command = shellCommand(temporaryFolder(), 'kill -KILL $$');
  await expect(command.status()).rejects.toThrow('The state of the update cannot be read: the command ended with a signal');
});

it('a silent command does not hold the request, and may still begin', async () => {
  const folder = temporaryFolder();
  const pid = path.join(folder, 'pid');
  const command = shellCommand(folder, `echo $$ > '${pid}'; exec sleep 60`, 3000);

  const began = command.start(OLD);

  await expect(began).rejects.toThrow('npm run update is silent for 3 seconds. It may still begin');
  await expect(began).rejects.toBeInstanceOf(UpdateCommandError);
  expect(process.kill(-savedPid(pid), 'SIGKILL')).toBe(true);
});

it('a state that does not come is given up, and its command is ended', async () => {
  const folder = temporaryFolder();
  const pid = path.join(folder, 'pid');
  const command = shellCommand(folder, `trap '' TERM; echo $$ > '${pid}'; exec sleep 60`, 3000);

  await expect(command.status()).rejects.toThrow('The state of the update cannot be read: no answer in 3 seconds');

  const ended = savedPid(pid);
  expect(() => process.kill(ended, 0)).toThrow('ESRCH');
});

it('without Node the reason is given, and nothing is left behind', async () => {
  const folder = temporaryFolder();
  const before = leftOutputs();
  const command = new NodeUpdateCommand({ node: path.join(folder, 'node'), code: folder });

  await expect(command.start(OLD)).rejects.toThrow(/^npm run update did not start: .*ENOENT/);
  await expect(command.status()).rejects.toThrow(/^The state of the update cannot be read: .*ENOENT/);
  await expect(command.start(OLD)).rejects.toBeInstanceOf(UpdateCommandError);

  expect(leftOutputs().filter((name) => !before.includes(name))).toEqual([]);
});

it('the real command goes on after nobody reads it', { timeout: 60_000 }, async () => {
  const folder = temporaryFolder();
  vi.stubEnv('NIGHTDOKK_PROJECT_DIR', folder);
  vi.stubEnv('NIGHTDOKK_DB_PATH', path.join(folder, 'test.db'));
  onTestFinished(() => void vi.unstubAllEnvs());
  const command = new NodeUpdateCommand({ node: process.execPath, code: REPOSITORY });
  const update = async () => readJson(CommandStatus, await command.status()).update;
  expect(await update()).toBeNull();

  expect(await command.start(git(REPOSITORY, 'rev-parse', 'HEAD'))).toBeNull();

  const child = vi.mocked(spawn).mock.results.at(-1)?.value as ChildProcess;
  if (child.exitCode === null) await once(child, 'exit');
  const failed = await update();
  expect([child.exitCode, failed?.phase]).toEqual([1, 'failed']);
  expect(failed?.problem).toContain('git remote failed');
});
