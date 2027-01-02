import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { later, timeOf } from '../core/time.ts';
import { DailyBackups } from '../database/backups.ts';
import { doctorWorld } from '../test/doctorWorld.ts';
import { EXECUTOR_PROGRAM } from '../test/executorProgram.ts';
import { git, withoutOwnGitSettings } from '../test/realExecutor.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { commitFile } from '../test/updates.ts';
import { doctorCommand } from './doctor.ts';
import { databaseFiles } from './settings.ts';
import { updateKindsCommand } from './updateKinds.ts';

beforeEach(withoutOwnGitSettings);

function printed() {
  const [log, error] = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error')].map((each) => each.mockImplementation(() => undefined));
  onTestFinished(() => void vi.restoreAllMocks());
  return { log, error };
}

it('the update command reads the kinds between two commits, and leaves nothing behind', async () => {
  const { log } = printed();
  const [temporary, code] = [temporaryFolder(), temporaryFolder()];
  vi.stubEnv('TMPDIR', temporary);
  vi.stubEnv('PYTHONPATH', path.join(EXECUTOR_PROGRAM.folder, 'src'));
  vi.stubEnv('NIGHTDOKK_SESSION_CPUS', '0');
  vi.stubEnv('NIGHTDOKK_SESSION_MEMORY_MB', 'none');
  git(code, 'init', '--quiet', '-b', 'main');
  const before = commitFile(code, 'backend/code.py', 'first');
  const kinds = async () => {
    await updateKindsCommand({ python: EXECUTOR_PROGRAM.python, code, before });
    return log?.mock.lastCall;
  };

  expect(await kinds()).toEqual(['']);
  commitFile(code, 'frontend/src/new.tsx', 'page');
  commitFile(code, 'docs/new.md', 'text');
  expect(await kinds()).toEqual(['page']);
  commitFile(code, 'scripts/supervisor.mjs', 'changed');
  expect(await kinds()).toEqual(['page code']);

  const unknown = { python: EXECUTOR_PROGRAM.python, code, before: 'f'.repeat(40) };
  await expect(updateKindsCommand(unknown)).rejects.toThrow('f'.repeat(40));
  expect(readdirSync(temporary)).toEqual([]);
}, 20_000);

const DAY = 24 * 60 * 60 * 1000;
const PORTS = ['--backend-port', '8000', '--frontend-port', '5173'];

it('the doctor reads its setup from the environment', async () => {
  const { log } = printed();
  const { files, repository, computer } = doctorWorld();
  const env = { NIGHTDOKK_DB_PATH: files.database, NIGHTDOKK_SESSION_IMAGE: 'an-image', NIGHTDOKK_SESSION_MEMORY_MB: '9000' };
  const place = { env, code: repository, host: computer };

  expect(await doctorCommand([...PORTS, '--json'], place)).toBe(0);
  const { checks } = JSON.parse(String(log?.mock.lastCall?.[0])) as { checks: { name: string; message: string }[] };
  const messages = Object.fromEntries(checks.map(({ name, message }) => [name, message]));
  expect(messages).toMatchObject({
    'session image': 'an-image matches containers/',
    database: `${files.database} is writable and migrated`,
    'backend port': '8000 is free',
    'frontend port': '5173 is free',
  });

  expect(await doctorCommand(PORTS, place)).toBe(0);
  expect(log?.mock.lastCall?.[0]).toMatch(/^OK {4}git: installed\n/);
  const wrong = { ...env, NIGHTDOKK_PROJECT_DIR: 'relative' };
  await expect(doctorCommand(PORTS, { ...place, env: wrong })).rejects.toThrow('NIGHTDOKK_PROJECT_DIR');
  await expect(doctorCommand(PORTS, { ...place, env: { ...env, NIGHTDOKK_SESSION_IMAGE: '' } })).rejects.toThrow('NIGHTDOKK_SESSION_IMAGE');
});

it('the copies of the old server stay as they are and count for nothing', async () => {
  const { log } = printed();
  const { root, files, repository, computer, settings } = doctorWorld();
  const copies = path.join(root, 'copies');
  const env = { NIGHTDOKK_DB_PATH: files.database, NIGHTDOKK_BACKUP_DIR: copies, NIGHTDOKK_SESSION_IMAGE: 'an-image' };
  const now = timeOf(new Date());
  const old = [
    ...Array.from({ length: 9 }, (_, day) => `daily-${later(now, -day * DAY).slice(0, 10)}.db`),
    ...Array.from({ length: 6 }, (_, week) => `weekly-2026-W0${String(week + 1)}.db`),
    'schema-006-1a2b3c4d.db',
  ];
  mkdirSync(copies);
  for (const name of old) writeFileSync(path.join(copies, name), `old ${name}`);
  settings.setAutoBackup(true);
  const newest = async () => {
    await doctorCommand([...PORTS, '--json'], { env, code: repository, host: computer });
    const { checks } = JSON.parse(String(log?.mock.lastCall?.[0])) as { checks: { name: string; message: string }[] };
    return checks.find(({ name }) => name === 'backups')?.message;
  };
  const backups = new DailyBackups(settings, databaseFiles(env).backups, () => now);

  expect(await newest()).toContain(`no daily backup in ${path.join(copies, 'server')}`);
  for (const ago of [35, 28, 21, 14, 7, 6, 5, 4, 3, 2, 1, 0]) await backups.backUpIfOn(later(now, -ago * DAY));

  expect(await newest()).toBe(`newest daily backup is from ${now.slice(0, 10)}`);
  const own = readdirSync(path.join(copies, 'server'));
  expect([own.filter((name) => name.startsWith('daily-')).length, own.filter((name) => name.startsWith('weekly-')).length]).toEqual([7, 4]);
  expect(readdirSync(copies).sort()).toEqual([...old, 'server'].sort());
  for (const name of old) expect(readFileSync(path.join(copies, name), 'utf8')).toBe(`old ${name}`);
}, 30_000);

it.each([
  [[], '--backend-port needs the number of a port'],
  [['--backend-port', '8000', '--frontend-port', 'x'], '--frontend-port needs the number of a port'],
  [['--backend-port', '8000', '--frontend-port', '70000'], '--frontend-port needs the number of a port'],
  [[...PORTS, '--wrong'], "Unknown option '--wrong'"],
])('a wrong use of the doctor says what it needs: %j', async (args, problem) => {
  const { error } = printed();
  const { repository, computer } = doctorWorld();
  expect(await doctorCommand(args, { env: {}, code: repository, host: computer })).toBe(2);
  expect(error?.mock.lastCall?.[0]).toContain(problem);
  expect(computer.commands).toEqual([]);
});
