import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { readOnce } from '../database/database.ts';
import { type Migration, MIGRATIONS } from '../database/migrations.ts';
import { sql } from '../database/sql.ts';
import { HomeNetworkSite } from '../features/network-site/site.ts';
import { Visitor } from '../test/serverProcess.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { serverPartsOf } from '../test/stories/newServer.ts';
import { type PretendParts, pretendPartsIn } from '../test/stories/playStory.ts';
import { startServer } from './server.ts';
import { StopRequest } from './stopRequest.ts';

const NEWER: Migration = {
  name: '002_newer.sql',
  needs: '002_newer.sql',
  script: 'CREATE INDEX newer_sessions ON sessions (title); ALTER TABLE connected_devices ADD COLUMN newer TEXT;',
};

function installedCode(): { readonly code: string; readonly environment: Record<string, string> } {
  const versions = temporaryFolder();
  const ownList = { NIGHTDOKK_FORBIDDEN_PHRASES: path.join(versions, 'no-phrases.txt') };
  const code = path.join(versions, 'version');
  const pages = path.join(code, 'frontend/dist');
  mkdirSync(pages, { recursive: true });
  writeFileSync(path.join(pages, 'index.html'), 'the product');
  return { code, environment: { ...ownList, NIGHTDOKK_UPDATE_STATE: path.join(versions, 'state.db') } };
}

async function startVersion(given: PretendParts) {
  const parts = serverPartsOf(given);
  let isFree = false;
  const free = (): void => {
    if (!isFree) parts.open.close();
    isFree = true;
  };
  onTestFinished(free);
  const network = { homeAddress: () => Promise.resolve('127.0.0.1'), usualPort: 0 };
  const stop = new StopRequest(parts.starts, 20_000);
  const server = await startServer({ ...parts, ...installedCode(), network }, stop, { host: '127.0.0.1', port: 0 });
  const end = async (): Promise<boolean> => {
    stop.askToStop();
    return server.end().finally(free);
  };
  onTestFinished(async () => {
    if (!stop.signal.aborted) await end();
  });
  return { visitor: new Visitor(() => server.port), end };
}

function opensAgain(): Promise<void> {
  const open = Reflect.get(HomeNetworkSite.prototype, 'open');
  const { promise, resolve } = Promise.withResolvers<undefined>();
  vi.spyOn(HomeNetworkSite.prototype, 'open').mockImplementationOnce(async function (this: HomeNetworkSite, ...given) {
    await open.apply(this, given);
    resolve(undefined);
  });
  return promise;
}

function addMigration(): void {
  const known = MIGRATIONS as Migration[];
  known.push(NEWER);
  onTestFinished(() => void known.splice(known.indexOf(NEWER), 1));
}

async function eventsUntil(visitor: Visitor, session: string, text: string, times = 1): Promise<string> {
  const { body } = await visitor.fetch(`${session}/events/stream`);
  let read = '';
  for await (const part of body?.pipeThrough(new TextDecoderStream()) ?? []) {
    read += part;
    if (read.split(text).length > times) return read;
  }
  throw new Error(`The events ended without '${text}': ${read}`);
}

it('a working agent and a connected device are kept by a version with a new migration', async () => {
  const given = pretendPartsIn(temporaryFolder());
  const { containers, requests } = given.executor;
  const before = await startVersion(given);
  const [project] = (await (await before.visitor.fetch('/api/projects')).json()) as { id: string }[];
  const wanted = { project_id: project?.id, title: 'Work', provider: 'codex', agent: 'coder', prompt: 'Run tests' };
  const started = await before.visitor.post('/api/sessions', wanted);
  expect(started.status).toBe(201);
  const session = `/api/sessions/${((await started.json()) as { id: string }).id}`;
  containers.says('container-1', ['id', 'progress']);
  await eventsUntil(before.visitor, session, 'tool_call');
  const device = await before.visitor.connectDevice();
  expect(await before.end()).toBe(true);

  addMigration();
  const opened = opensAgain();
  const after = await startVersion(given);
  await opened;
  expect(await (await after.visitor.fetch('/api/remote-access')).json()).toMatchObject({ available: true });
  expect(await (await device.fetch('/')).text()).toBe('the product');
  containers.says('container-1', ['progress']);
  await eventsUntil(device, session, 'tool_call', 2);
  containers.says('container-1', ['done']);
  containers.exits('container-1', 0);
  const events = await eventsUntil(device, session, 'event: over');
  expect(events.match(/tool_call/g)).toHaveLength(2);
  expect(await (await device.fetch(session)).json()).toMatchObject({ state: 'completed', stream_line_offset: 4 });
  const sent = requests.takeSent().map((each) => Object.keys(each)[0]);
  expect([sent.filter((name) => name === 'create'), sent.includes('stop')]).toEqual([['create'], false]);
  const database = path.join(given.folder, 'story.db');
  expect(readOnce(database, sql`SELECT newer FROM connected_devices`)).toEqual([{ newer: null }]);
  expect(readOnce(database, sql`SELECT name FROM schema_migrations ORDER BY name`).at(-1)).toEqual({ name: NEWER.name });
}, 30_000);
