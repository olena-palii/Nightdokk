import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { temporaryFolder } from '../test/storedSession.ts';
import { databaseFiles, logsRequests, projectFolder, sessionLimits, startScripts } from './settings.ts';

it('session limits come from the environment', () => {
  const environment = { NIGHTDOKK_SESSION_CPUS: '4', NIGHTDOKK_SESSION_MEMORY_MB: '8192' };
  expect(sessionLimits(environment)).toEqual({ cpus: 4, memoryMb: 8192 });
  expect(sessionLimits({})).toEqual({ cpus: 2, memoryMb: 4096 });
  expect(sessionLimits({ NIGHTDOKK_SESSION_CPUS: '1', NIGHTDOKK_SESSION_MEMORY_MB: '512' })).toEqual({ cpus: 1, memoryMb: 512 });
});

it.each([
  ['NIGHTDOKK_SESSION_CPUS', '0', 'at least 1 CPU, got 0'],
  ['NIGHTDOKK_SESSION_CPUS', '1.5', "must be a whole number, got '1.5'"],
  ['NIGHTDOKK_SESSION_CPUS', '', "must be a whole number, got ''"],
  ['NIGHTDOKK_SESSION_MEMORY_MB', '511', 'at least 512 MB of memory, got 511'],
  ['NIGHTDOKK_SESSION_MEMORY_MB', '4g', "must be a whole number, got '4g'"],
  ['NIGHTDOKK_SESSION_MEMORY_MB', '-1', "must be a whole number, got '-1'"],
])('an unusable session limit is rejected: %s=%s', (name, value, problem) => {
  expect(() => sessionLimits({ [name]: value })).toThrow(problem);
});

it('the backups are beside the real database, or in a folder of their own', () => {
  const folder = temporaryFolder();
  mkdirSync(path.join(folder, 'real'));
  writeFileSync(path.join(folder, 'real/nightdokk.db'), '');
  symlinkSync('real/nightdokk.db', path.join(folder, 'link.db'));
  const database = path.join(folder, 'real/nightdokk.db');
  const env = { NIGHTDOKK_DB_PATH: path.join(folder, 'link.db') };
  expect(databaseFiles({ ...env, NIGHTDOKK_BACKUP_DIR: '' })).toEqual({ database, backups: path.join(folder, 'real/backups') });
  expect(databaseFiles({ ...env, NIGHTDOKK_BACKUP_DIR: `${folder}/x/../copies` }).backups).toBe(path.join(folder, 'copies/server'));
  for (const unset of [{}, { NIGHTDOKK_DB_PATH: '' }]) {
    expect(() => databaseFiles(unset)).toThrow('NIGHTDOKK_DB_PATH environment variable must be set');
  }
});

it('the project folder is the one of the code unless an existing absolute folder is named', () => {
  const folder = temporaryFolder();
  const link = path.join(folder, 'link');
  mkdirSync(path.join(folder, 'project'));
  symlinkSync('project', link);
  expect(projectFolder({}, '/code')).toBe('/code');
  expect(projectFolder({ NIGHTDOKK_PROJECT_DIR: '' }, '/code')).toBe('/code');
  expect(projectFolder({ NIGHTDOKK_PROJECT_DIR: link }, '/code')).toBe(path.join(folder, 'project'));
  for (const wrong of ['.', path.join(folder, 'missing')]) {
    expect(() => projectFolder({ NIGHTDOKK_PROJECT_DIR: wrong }, '/code')).toThrow(`must be an existing absolute folder: ${wrong}`);
  }
});

it('the scripts that npm start has loaded are read, and wrong ones are refused', () => {
  expect(startScripts({})).toBeNull();
  const scripts = { 'scripts/run.mjs': 'a1', 'scripts/new.mjs': null };
  expect(startScripts({ NIGHTDOKK_START_SCRIPTS: JSON.stringify(scripts) })).toEqual(scripts);
  for (const wrong of ['', '[]', '{"a": 1}']) expect(() => startScripts({ NIGHTDOKK_START_SCRIPTS: wrong })).toThrow();
});

it.each([
  [{}, true],
  [{ NIGHTDOKK_REQUEST_LOG: 'on' }, true],
  [{ NIGHTDOKK_REQUEST_LOG: 'off' }, false],
])('requests are logged unless the log is off: %j', (environment, isShown) => {
  expect(logsRequests(environment)).toBe(isShown);
});
