import { once } from 'node:events';
import { get, type IncomingMessage } from 'node:http';
import { afterEach, expect, it, vi } from 'vitest';
import { ExecutorFailedError, NodeUnavailableError, NoSuchArtifactError, NotFoundError } from '../core/errors.ts';
import { create } from '../core/model.ts';
import { Artifact } from '../core/artifact.ts';
import type { Session } from '../core/session.ts';
import { SqliteArtifactRepository } from '../database/artifacts.ts';
import { ID, idOf, NOW } from '../test/samples.ts';
import { SESSION, storedApi } from '../test/storedApi.ts';
import { aRun, aStep, storedRuns } from '../test/storedRuns.ts';
import { anotherSession, storedSession } from '../test/storedSession.ts';
import { type Listening, listen } from './listen.ts';

const MISSING = `/api/sessions/${idOf(2)}`;
const CONTENT = `${SESSION}/artifacts/${idOf(5)}/content`;

const artifact = create(Artifact, {
  id: idOf(5),
  session_id: ID,
  direction: 'user_input',
  relative_path: 'attachments/input.txt',
  mime_type: 'text/plain',
  size_bytes: 6,
  created_at: NOW,
});

const open: Listening[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((server) => server.close(0)));
});

async function* piecesOf(...pieces: readonly string[]): AsyncGenerator<Uint8Array> {
  for (const piece of pieces) yield await Promise.resolve(new TextEncoder().encode(piece));
}

it('a session is shown as it is stored', async () => {
  const { database, session } = storedSession();
  const { ask } = storedApi(database);

  expect(await ask(SESSION)).toEqual({ status: 200, body: { ...session, pr_url: null } });
  expect((await ask('/api/sessions/first')).status).toBe(422);
});

it('sessions are listed by project, state and tag', async () => {
  const stored = storedRuns();
  stored.runs.createRun(aRun(2), ['nightly']);
  stored.sessions.createSession(aStep(3, 2, { state: 'completed' }));
  stored.sessions.createSession(anotherSession(4, { state: 'completed' }), ['before', '']);
  const { ask } = storedApi(stored.database);
  const list = async (query: string) => ((await ask(`/api/sessions${query}`)).body as Session[]).map(({ id }) => id);

  expect(await list('')).toEqual([ID, idOf(3), idOf(4)]);
  expect(await list('?state=completed')).toEqual([idOf(3), idOf(4)]);
  expect(await list('?tag=before')).toEqual([ID, idOf(4)]);
  expect(await list('?tag=nightly')).toEqual([idOf(3)]);
  expect(await list('?tag=')).toEqual([idOf(4)]);
  expect(await list('?tag=after')).toEqual([]);
  expect(await list(`?project_id=${ID}&state=completed&tag=before`)).toEqual([idOf(4)]);
  expect(await list(`?project_id=${idOf(2)}`)).toEqual([]);
  expect((await ask('/api/sessions?state=done')).status).toBe(422);
  expect((await ask('/api/sessions?project_id=first')).status).toBe(422);
});

it('the tokens of a session are shown for each model and together', async () => {
  const { ask, sessionUsage } = storedApi(storedSession().database);
  const counts = { input_tokens: 2, output_tokens: 1, cache_read_tokens: 0, cache_write_tokens: 0 };
  const usage = { by_model: [{ ...counts, model: null }], totals: counts };
  sessionUsage.mockReturnValue(usage);

  expect(await ask(`${SESSION}/usage`)).toEqual({ status: 200, body: usage });
  expect(sessionUsage).toHaveBeenCalledWith(ID);
});

it('the folder and the question before an archive are passed on', async () => {
  const { ask, files } = storedApi(storedSession().database);
  files.files.mockResolvedValue({ path: '/sessions/1' });
  files.previewArchive.mockResolvedValue({ stops_agent: true, uncommitted_changes: null });

  expect(await ask(`${SESSION}/files`)).toEqual({ status: 200, body: { path: '/sessions/1' } });
  expect(await ask(`${SESSION}/archive`)).toEqual({ status: 200, body: { stops_agent: true, uncommitted_changes: null } });
  expect([files.files.mock.calls, files.previewArchive.mock.calls]).toEqual([[[ID]], [[ID]]]);
});

it('a session that does not exist is not found at any address', async () => {
  const { ask, files, sessionUsage } = storedApi(storedSession().database);
  const missing = new NotFoundError(`Session not found: ${idOf(2)}`);
  for (const part of Object.values(files)) part.mockRejectedValue(missing);
  sessionUsage.mockImplementation(() => {
    throw missing;
  });

  for (const address of ['', '/usage', '/files', '/archive', '/artifacts', `/artifacts/${idOf(5)}/content`]) {
    expect(await ask(`${MISSING}${address}`)).toEqual({ status: 404, body: { detail: missing.message } });
  }
});

it('what needs the disk of the computer is unavailable while the executor does not answer', async () => {
  const { ask, files } = storedApi(storedSession().database);
  for (const part of Object.values(files)) part.mockRejectedValue(new NodeUnavailableError());

  for (const address of [`${SESSION}/files`, `${SESSION}/archive`, CONTENT]) {
    expect(await ask(address)).toEqual({ status: 503, body: { detail: 'Podman is not responding' } });
  }
});

it('a query parameter given twice is refused', async () => {
  const { ask } = storedApi(storedSession().database);

  expect((await ask('/api/sessions?tag=before&tag=before')).status).toBe(422);
});

it('artifacts are listed and downloaded', async () => {
  const { database } = storedSession();
  new SqliteArtifactRepository(database).addArtifact(artifact);
  const { app, ask, files } = storedApi(database);
  files.openArtifact.mockResolvedValue({ artifact, content: piecesOf('sam', 'ple') });

  expect(await ask(`${SESSION}/artifacts`)).toEqual({ status: 200, body: [artifact] });
  const response = await app.request(CONTENT);

  expect(files.openArtifact).toHaveBeenCalledWith(ID, idOf(5));
  expect([response.status, await response.text()]).toEqual([200, 'sample']);
  expect(response.headers.get('content-disposition')).toBe('attachment');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
});

it.each([
  ['text/plain', 'text/plain; charset=utf-8'],
  ['text/csv; charset=latin-1', 'text/csv; charset=latin-1'],
  ['image/png', 'image/png'],
])('an artifact of the type %s is sent as %s', async (mime_type, sent) => {
  const { app, files } = storedApi(storedSession().database);
  files.openArtifact.mockResolvedValue({ artifact: { ...artifact, mime_type }, content: piecesOf() });

  expect((await app.request(CONTENT)).headers.get('content-type')).toBe(sent);
});

async function serve(app: ReturnType<typeof storedApi>['app']): Promise<number> {
  const server = await listen(app, 0);
  open.push(server);
  return server.port;
}

async function askOn(port: number, path: string): Promise<IncomingMessage> {
  const [response] = (await once(get({ host: '127.0.0.1', port, path, agent: false }), 'response')) as [IncomingMessage];
  return response;
}

function endlessArtifact() {
  const reading = { pieces: 0, closed: Promise.withResolvers<string>() };
  async function* content(): AsyncGenerator<Uint8Array> {
    try {
      for (;;) {
        reading.pieces += 1;
        yield await Promise.resolve(new Uint8Array(1024 * 1024));
      }
    } finally {
      reading.closed.resolve('closed');
    }
  }
  return { reading, opened: { artifact, content: content() } };
}

it('a slow download is read no faster than it is taken', async () => {
  const { app, ask, files } = storedApi(storedSession().database);
  const { reading, opened } = endlessArtifact();
  files.openArtifact.mockResolvedValue(opened);
  const reader = ((await app.request(CONTENT)).body as ReadableStream<Uint8Array>).getReader();

  await reader.read();
  expect((await ask(SESSION)).status).toBe(200);
  expect(reading.pieces).toBeLessThan(4);
  await reader.cancel();
});

it('a download ends when the page leaves', async () => {
  const { app, files } = storedApi(storedSession().database);
  const { reading, opened } = endlessArtifact();
  files.openArtifact.mockResolvedValue(opened);
  const response = await askOn(await serve(app), CONTENT);

  response.destroy();

  await expect(reading.closed.promise).resolves.toBe('closed');
});

it.each(['piece', 'end'])('a page that leaves while the next %s is read is no failure', async (next) => {
  const { app, files, log } = storedApi(storedSession().database);
  const [asked, ready] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  async function* slow(): AsyncGenerator<Uint8Array> {
    yield* piecesOf('first');
    asked.resolve(undefined);
    await ready.promise;
    if (next === 'piece') yield* piecesOf('second');
  }
  files.openArtifact.mockResolvedValue({ artifact, content: slow() });
  const reader = ((await app.request(CONTENT)).body as ReadableStream<Uint8Array>).getReader();
  await reader.read();
  const waiting = reader.read();
  await asked.promise;

  const left = reader.cancel();
  ready.resolve(undefined);
  await Promise.all([left, waiting]);

  expect(log.error).not.toHaveBeenCalled();
});

it('a page that only asks for the headers leaves nothing open', async () => {
  const { app, files } = storedApi(storedSession().database);
  const { reading, opened } = endlessArtifact();
  files.openArtifact.mockResolvedValue(opened);

  const response = await app.request(CONTENT, { method: 'HEAD' });

  expect([response.status, response.headers.get('content-disposition')]).toEqual([200, 'attachment']);
  await expect(reading.closed.promise).resolves.toBe('closed');
});

it.each([
  [new NoSuchArtifactError('gone'), 404, 'Artifact content unavailable'],
  [new ExecutorFailedError('no permission'), 404, 'Artifact content unavailable'],
  [new NodeUnavailableError(), 503, 'Podman is not responding'],
])('content that cannot be opened or read: %s', async (error, status, detail) => {
  const { ask, files } = storedApi(storedSession().database);
  async function* content(): AsyncGenerator<Uint8Array> {
    await Promise.reject(error);
    yield new Uint8Array();
  }
  files.openArtifact.mockResolvedValueOnce({ artifact, content: content() }).mockRejectedValueOnce(error);

  expect(await ask(CONTENT)).toEqual({ status, body: { detail } });
  expect(await ask(CONTENT)).toEqual({ status, body: { detail } });
});

it('a download that breaks off does not look complete', async () => {
  const { app, files, log } = storedApi(storedSession().database);
  const arrived = Promise.withResolvers<undefined>();
  async function* broken(): AsyncGenerator<Uint8Array> {
    yield* piecesOf('half');
    await arrived.promise;
    throw new NodeUnavailableError();
  }
  files.openArtifact.mockResolvedValue({ artifact, content: broken() });
  const printed = vi.spyOn(console, 'error').mockImplementation(() => undefined);

  const response = await askOn(await serve(app), CONTENT);
  const ended = once(response, 'end');
  const [half] = (await once(response, 'data')) as [Buffer];
  arrived.resolve(undefined);

  await expect(ended).rejects.toMatchObject({ code: 'ECONNRESET' });
  expect([response.statusCode, half.toString()]).toEqual([200, 'half']);
  expect(log.error).toHaveBeenCalledOnce();
  printed.mockRestore();
});

it('a download that breaks off at once does not look complete either', async () => {
  const { app, files } = storedApi(storedSession().database);
  async function* broken(): AsyncGenerator<Uint8Array> {
    yield* piecesOf('half');
    throw new NodeUnavailableError();
  }
  files.openArtifact.mockResolvedValue({ artifact, content: broken() });
  const printed = vi.spyOn(console, 'error').mockImplementation(() => undefined);

  const port = await serve(app);
  const isWhole = async () => {
    const response = await askOn(port, CONTENT);
    await once(response.resume(), 'end');
    return response.statusCode === 200;
  };

  expect(await isWhole().catch(() => false)).toBe(false);
  printed.mockRestore();
});
