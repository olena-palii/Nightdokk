import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { expect, it, onTestFinished, vi } from 'vitest';
import { temporaryFolder } from '../test/storedSession.ts';
import { pagesBuilder } from './pageBuild.ts';

vi.mock(import('node:child_process'), { spy: true });

function frontendWith(script: string) {
  const folder = temporaryFolder();
  const [frontend, npm] = [path.join(folder, 'frontend'), path.join(folder, 'npm')];
  mkdirSync(path.join(frontend, 'node_modules'), { recursive: true });
  writeFileSync(npm, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  const stopping = new AbortController();
  return { frontend, npm, stopping, program: { npm, frontend, stopping: stopping.signal } };
}

async function hangingBuild() {
  const alive = createServer();
  alive.listen(0, '127.0.0.1');
  await once(alive, 'listening');
  onTestFinished(() => void alive.close());
  const { port } = alive.address() as { port: number };
  const connect = `require('node:net').connect(${String(port)}, '127.0.0.1')`;
  const child = once(alive, 'connection').then(([socket]: Socket[]) => {
    const ended = new Promise<void>((resolve) => socket?.on('error', () => undefined).once('close', () => resolve()));
    socket?.resume();
    return { ended };
  });
  return { ...frontendWith(`'${process.execPath}' -e "${connect}" &\nwait`), child };
}

it('the pages are built into the given folder', async () => {
  const { program, frontend } = frontendWith('[ "$*" = "$WANTED" ] || { echo "$*" >&2; exit 1; }');
  process.env.WANTED = `--prefix ${frontend} run build -- --outDir /new pages --emptyOutDir`;
  onTestFinished(() => {
    delete process.env.WANTED;
  });

  expect(await pagesBuilder(program)('/new pages')).toBeNull();
  expect(await pagesBuilder(program)('/other')).toBe(
    `The site could not be built: --prefix ${frontend} run build -- --outDir /other --emptyOutDir`,
  );
});

it.each([
  ['echo shown; echo first >&2; printf "the reason\\n\\n" >&2; exit 2', 'the reason'],
  ['echo shown; exit 2', 'no output'],
  ['kill -KILL $$', 'no output'],
])('a build that fails gives the last line of its errors: %s', async (script, reason) => {
  expect(await pagesBuilder(frontendWith(script).program)('/new')).toBe(`The site could not be built: ${reason}`);
});

it('without the packages of the frontend or without npm the reason is given', async () => {
  const { program } = frontendWith('exit 0');
  const npm = path.join(program.frontend, 'npm');
  expect(await pagesBuilder({ ...program, npm })('/new')).toBe(`The site could not be built: ${npm} is not installed`);
  expect(await pagesBuilder({ ...program, frontend: path.join(program.frontend, 'other') })('/new')).toBe(
    'The site cannot be built because the frontend is not installed. Run npm run setup',
  );
});

it('a build that cannot start for another reason fails with that reason', async () => {
  const withoutStreams = new EventEmitter();
  vi.mocked(spawn).mockReturnValueOnce(withoutStreams as never);
  const building = pagesBuilder(frontendWith('exit 0').program)('/new');
  withoutStreams.emit('error', new Error('spawn EMFILE'));
  await expect(building).rejects.toThrow('spawn EMFILE');
});

it.each(['a stop', 'its time'])('%s ends the build with its child processes', async (way) => {
  const { program, stopping, child } = await hangingBuild();
  const building = pagesBuilder({ ...program, waitMs: way === 'a stop' ? 60_000 : 2000 })('/new');
  const { ended } = await child;

  if (way === 'a stop') stopping.abort();

  const reason = way === 'a stop' ? 'Nightdokk is stopping' : 'no answer in 2 seconds';
  expect(await building).toBe(`The site could not be built: ${reason}`);
  await ended;
});

it('no build starts after a stop', async () => {
  const { program, stopping } = frontendWith('exit 0');
  stopping.abort();
  expect(await pagesBuilder(program)('/new')).toBe('The site could not be built: Nightdokk is stopping');
});
