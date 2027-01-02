import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { expect, it, onTestFinished, vi } from 'vitest';
import { EXECUTOR_PROGRAM } from '../test/executorProgram.ts';
import { git, withoutOwnGitSettings } from '../test/realExecutor.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { commitFile } from '../test/updates.ts';
import { runCommand } from './commands.ts';
import { prototypeLinkCommand } from './prototypeLink.ts';

vi.mock('./prototypeLink.ts', { spy: true });

const MAIN = path.join(import.meta.dirname, 'main.ts');
const ADDRESS = ['--host', '127.0.0.1', '--port', '0'];
const PORTS = ['--backend-port', '1', '--frontend-port', '2'];

function nightdokk(args: readonly string[], settings: NodeJS.ProcessEnv = {}) {
  const folder = temporaryFolder();
  mkdirSync(path.join(folder, 'relative'));
  const database = path.join(folder, 'data/nightdokk.db');
  const env = { PATH: process.env.PATH, NIGHTDOKK_DB_PATH: database, ...settings };
  const { status, stdout, stderr } = spawnSync(process.execPath, [MAIN, ...args], { cwd: folder, env, encoding: 'utf8', timeout: 20_000 });
  return { status, stdout, stderr, hasDatabase: existsSync(path.dirname(database)) };
}

it.each([
  ['doctor', [...PORTS, '--wrong'], 2, 'Usage: doctor '],
  ['prototype-link', [], 2, 'Usage: prototype-link '],
  ['prototype-link', ['--links', 'missing.sock'], 1, 'The prototype is not shared'],
  ['update-kinds', [], 2, 'Usage: update-kinds <commit>'],
  ['update-kinds', ['HEAD', 'more'], 2, 'Usage: update-kinds <commit>'],
  ['--port', ['0'], 1, '--host is missing'],
  ['update-try', [], 1, "Unexpected argument 'update-try'"],
])('the first argument chooses what runs: %s %j', (name, options, status, said) => {
  const ended = nightdokk([name, ...options]);
  expect(ended).toMatchObject({ status, stdout: '', hasDatabase: false });
  expect(ended.stderr).toContain(said);
});

it('the kinds of an update are read in the folder of the code', async () => {
  withoutOwnGitSettings();
  const log = vi.spyOn(console, 'log').mockReturnValue(undefined);
  const exitCode = process.exitCode;
  onTestFinished(() => {
    vi.restoreAllMocks();
    process.exitCode = exitCode;
  });
  const code = temporaryFolder();
  git(code, 'init', '--quiet', '-b', 'main');
  const before = commitFile(code, 'docs/old.md', 'text');
  commitFile(code, 'frontend/src/new.tsx', 'page');
  symlinkSync(EXECUTOR_PROGRAM.folder, path.join(code, 'backend'));

  await runCommand(['update-kinds', before], {}, code);

  expect(process.exitCode).toBe(0);
  expect(log).toHaveBeenCalledExactlyOnceWith('page');
}, 20_000);

it.each(
  [ADDRESS, ['doctor', ...PORTS]].flatMap((command) => ['relative', '/missing-nightdokk-project'].map((wrong) => ({ command, wrong }))),
)('a wrong project folder is refused before a database is made: $command.0 $wrong', ({ command, wrong }) => {
  const ended = nightdokk(command, { NIGHTDOKK_PROJECT_DIR: wrong });
  expect(ended).toMatchObject({ status: 1, hasDatabase: false });
  expect(ended.stderr).toContain(`NIGHTDOKK_PROJECT_DIR must be an existing absolute folder: ${wrong}`);
});

it('a shared prototype ends the program, although its standard input is still open', async () => {
  const exit = vi.spyOn(process, 'exit').mockReturnValue(undefined as never);
  onTestFinished(() => void vi.restoreAllMocks());
  vi.mocked(prototypeLinkCommand).mockResolvedValueOnce(0);

  await runCommand(['prototype-link', '--links', 'links.sock', '--site', 'site'], {}, '/code');

  expect(prototypeLinkCommand).toHaveBeenCalledExactlyOnceWith(['--links', 'links.sock', '--site', 'site'], expect.anything());
  expect(exit).toHaveBeenCalledExactlyOnceWith(0);
});
