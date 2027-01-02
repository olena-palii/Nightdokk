import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { createApi } from '../api/app.ts';
import { askAt, newLog, pretendClock } from '../test/devices.ts';
import { type Link, visitorAt, writePages } from '../test/remoteAccess.ts';
import { pageVersionReader } from '../database/updateState.ts';
import { emptyDatabase, temporaryFolder } from '../test/storedSession.ts';
import { joinRemoteAccess } from './remote.ts';
import { listen } from '../api/listen.ts';

function installedVersion(folder: string) {
  const [code, page, state] = [path.join(folder, 'installed'), path.join(folder, 'page'), path.join(folder, 'state.db')];
  writePages(path.join(code, 'frontend/dist'), { 'index.html': 'installed', 'old.js': 'old' });
  writePages(path.join(page, 'frontend/dist'), { 'index.html': 'newer' });
  const database = new DatabaseSync(state);
  database.exec('CREATE TABLE state (id INTEGER PRIMARY KEY, json TEXT NOT NULL)');
  const update = () => {
    const json = JSON.stringify({ running: code, page: { commit: 'b'.repeat(40), folder: page }, update: null });
    database.prepare('INSERT INTO state VALUES (1, ?)').run(json);
    database.close();
  };
  return { code, environment: { NIGHTDOKK_UPDATE_STATE: state }, update };
}

it('a device gets the pages of the installed version, and the newer ones after an update of only the page', async () => {
  const folder = temporaryFolder();
  const { code, environment, update } = installedVersion(folder);
  const log = newLog();
  const remote = joinRemoteAccess({
    api: () => app,
    database: emptyDatabase(),
    clock: pretendClock(),
    log,
    environment,
    code,
    pageVersion: pageVersionReader(environment, { code, project: folder }, log),
    stopping: new AbortController().signal,
    network: { homeAddress: () => Promise.resolve('127.0.0.1'), usualPort: 0 },
  });
  const app = createApi({ startId: '', log, routes: remote.routes });
  const local = await listen(app, 0);
  onTestFinished(() => local.close(0));
  onTestFinished(() => remote.stop(0));
  const ask = (method: string, address: string, body: unknown) =>
    askAt(local.port, address, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  expect((await ask('PUT', '/api/remote-access', { enabled: true })).status).toBe(200);
  const { url } = JSON.parse((await ask('POST', '/api/remote-access/links', {})).text) as Link;
  const visitor = visitorAt(url);
  const { headers } = await visitor.ask('POST', visitor.link);
  const tablet = visitorAt(url, headers['set-cookie']?.[0]?.split(';')[0]);

  expect((await tablet.get('/')).text).toBe('installed');
  update();
  expect([(await tablet.get('/')).text, (await tablet.get('/old.js')).text]).toEqual(['newer', 'old']);
  expect(log.warning).not.toHaveBeenCalled();
});
