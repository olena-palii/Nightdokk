import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { expect, it } from 'vitest';
import { builtSite, newerPages } from '../features/network-site/builtPages.ts';
import { newLog } from '../test/devices.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { installedVersion, pageVersionReader, UpdateState } from './updateState.ts';

const [NEWER, NEWEST] = ['b'.repeat(40), 'c'.repeat(40)] as const;

function npmStart() {
  const folder = temporaryFolder();
  const npm = { folder, file: path.join(folder, 'state.db'), code: path.join(folder, 'installed'), page: path.join(folder, 'page') };
  const change = (text: string, value: string): void => {
    const database = new DatabaseSync(npm.file);
    database.prepare(text).run(value);
    database.close();
  };
  const write = (json: string): void => change('INSERT OR REPLACE INTO state VALUES (1, ?)', json);
  const save = (commit: string | null, running = npm.code): void => {
    const page = commit === null ? null : { commit, folder: npm.page };
    write(JSON.stringify({ running, page, update: null }));
  };
  const made = new DatabaseSync(npm.file);
  made.exec('CREATE TABLE state (id INTEGER PRIMARY KEY, json TEXT NOT NULL)');
  made.close();
  const log = newLog();
  return { ...npm, write, save, log, state: new UpdateState(npm.file, npm.code, log) };
}

it('the page is newer only while the code that it was made for runs', () => {
  const { page, save, state, log } = npmStart();
  const read = () => state.pageVersion();
  expect(read()).toBeNull();
  save(null);
  expect(read()).toBeNull();

  save(NEWER);
  expect(read()).toEqual({ commit: NEWER, folder: page });
  expect(newerPages(read)).toBe(path.join(page, 'frontend/dist'));

  save(NEWEST, page);
  expect(read()).toBeNull();
  expect([newerPages(read), newerPages(null)]).toEqual([null, null]);
  expect(log.warning).not.toHaveBeenCalled();
});

it('only an installed version has a built site', () => {
  const { folder, file, code } = npmStart();
  const environment = { NIGHTDOKK_UPDATE_STATE: file };
  const installed = installedVersion(environment, code);
  expect([installed, builtSite(installed)]).toEqual([code, null]);

  const site = path.join(code, 'frontend/dist');
  mkdirSync(site, { recursive: true });
  expect(builtSite(installed)).toBeNull();
  writeFileSync(path.join(site, 'index.html'), 'installed');
  expect(builtSite(installed)).toBe(site);

  const checkout = installedVersion(environment, path.join(folder, 'projects/nightdokk'));
  expect([checkout, installedVersion({}, code), builtSite(null)]).toEqual([null, null, null]);
});

it('a state that cannot be read does not change the version', () => {
  const { file, page, save, write, state, log } = npmStart();
  save(NEWER);
  const before = state.pageVersion();
  expect(before).toEqual({ commit: NEWER, folder: page });

  for (const text of ['half', '{"page":{"commit":1}}', 'null']) {
    write(text);
    expect(state.pageVersion()).toEqual(before);
  }
  rmSync(file);
  expect(state.pageVersion()).toEqual(before);

  const warnings = log.warning.mock.calls.map(([text]) => String(text));
  expect(warnings).toHaveLength(4);
  expect(warnings.filter((text) => !text.startsWith('The version of the page cannot be read: '))).toEqual([]);
});

it('a state that npm start is writing is waited for, and then keeps the version', () => {
  const { file, save, state, log } = npmStart();
  save(NEWER);
  const before = state.pageVersion();
  const writer = new DatabaseSync(file);
  writer.exec('BEGIN EXCLUSIVE');
  const began = performance.now();

  expect(state.pageVersion()).toEqual(before);

  expect(performance.now() - began).toBeGreaterThan(900);
  writer.close();
  expect(log.warning).toHaveBeenCalledOnce();
});

it('only an installed version that npm start runs has a newer page', () => {
  const { folder, file, code, page, save, log } = npmStart();
  save(NEWER);
  const environment = { NIGHTDOKK_UPDATE_STATE: file };

  expect(pageVersionReader(environment, { code, project: folder }, log)?.()).toEqual({ commit: NEWER, folder: page });
  expect(pageVersionReader(environment, { code, project: code }, log)).toBeNull();
  expect(pageVersionReader({}, { code, project: folder }, log)).toBeNull();
});
