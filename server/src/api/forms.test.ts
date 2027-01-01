import { readdirSync, statSync } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { InvalidValueError } from '../core/errors.ts';
import { pretendApi, textOfFile } from '../test/api.ts';
import { ID, idOf } from '../test/samples.ts';
import { listen } from './listen.ts';

const REPLY = `/api/sessions/${ID}/reply`;
const MIB = 1024 * 1024;

let temporary: string;

beforeEach(async () => {
  temporary = await mkdtemp(path.join(tmpdir(), 'nightdokk-forms-test-'));
  vi.stubEnv('TMPDIR', temporary);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(temporary, { recursive: true });
});

// eslint-disable-next-line security/detect-non-literal-fs-filename -- the folder of this test
const leftFiles = (): Promise<string[]> => readdir(temporary);

function bytesIn(folder: string): number {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the folder of this test
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a file in the folder of this test
  return files.reduce((sum, { parentPath, name }) => sum + statSync(path.join(parentPath, name)).size, 0);
}

function form(fields: Record<string, string>, files: readonly File[] = []): FormData {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.append(name, value);
  for (const file of files) body.append('files', file);
  return body;
}

const ANSWER = { question: '2', text: 'Use the files 😀' };
const fileOf = (bytes: number, name = 'large.bin'): File => new File([new Uint8Array(bytes)], name);

const raw = (body: string, type = 'multipart/form-data; boundary=X') => ({ method: 'POST', body, headers: { 'Content-Type': type } });
const part = (disposition: string, value: string): string => `--X\r\nContent-Disposition: form-data; ${disposition}\r\n\r\n${value}\r\n`;
const answerParts = part('name="question"', '2') + part('name="text"', 'hello');

it('a reply arrives with its text and files, over a real connection', async () => {
  const { app, actions } = pretendApi();
  const server = await listen(app, 0);
  const files = [new File(['one'], 'ünï/😀.txt', { type: 'text/plain' }), new File([''], 'empty')];

  const response = await fetch(`http://127.0.0.1:${String(server.port)}${REPLY}`, { method: 'POST', body: form(ANSWER, files) });
  await server.close(5_000);

  expect(response.status).toBe(200);
  expect(actions.reply).toHaveBeenCalledOnce();
  const [id, question, text, received] = actions.reply.mock.calls[0] ?? [];
  expect([id, question, text]).toEqual([ID, 2, 'Use the files 😀']);
  expect(received?.map((file) => [file.name, file.mime_type, textOfFile(file)])).toEqual([
    ['ünï/😀.txt', 'text/plain', 'one'],
    ['empty', 'application/octet-stream', ''],
  ]);
  expect(await leftFiles()).toEqual([]);
});

it('a reply needs no file, and an empty choice of files is none', async () => {
  const { app, actions } = pretendApi();

  await app.request(REPLY, raw(`${answerParts}${part('name="files"; filename=""', '')}--X--\r\n`));

  expect(actions.reply).toHaveBeenCalledExactlyOnceWith(ID, 2, 'hello', []);
});

it('files of exactly 25 MiB together are accepted', async () => {
  const { app, actions } = pretendApi();

  const response = await app.request(REPLY, { method: 'POST', body: form(ANSWER, [fileOf(MIB), fileOf(24 * MIB)]) });

  expect(response.status).toBe(200);
  expect(actions.reply.mock.calls[0]?.[3].map(({ content }) => content.byteLength)).toEqual([MIB, 24 * MIB]);
});

it.each([
  ['one byte more', [fileOf(MIB), fileOf(24 * MIB + 1)]],
  ['one file of 26 MiB', [fileOf(26 * MIB)]],
])('%s is refused, and no more than 25 MiB reach the disk', async (_case, files) => {
  const { app, actions, world } = pretendApi();
  let written = 0;
  world.onLook = () => {
    written = bytesIn(temporary);
  };

  const response = await app.request(REPLY, { method: 'POST', body: form(ANSWER, files) });

  expect(written).toBeLessThanOrEqual(25 * MIB);
  expect([response.status, await response.json()]).toEqual([413, { detail: 'Reply attachments exceed 25 MiB' }]);
  expect(actions.reply).not.toHaveBeenCalled();
  expect(await leftFiles()).toEqual([]);
});

it.each([
  ['no number', { question: 'two', text: 'hello' }, ['body', 'question'], 'two'],
  ['a question below 1', { question: '0', text: 'hello' }, ['body', 'question'], '0'],
  ['no text', { question: '2' }, ['body', 'text'], null],
  ['an empty text', { question: '2', text: '' }, ['body', 'text'], null],
])('%s is refused with its place', async (_case, fields, place, input) => {
  const { app, actions } = pretendApi();

  const response = await app.request(REPLY, { method: 'POST', body: form(fields) });

  expect(response.status).toBe(422);
  expect(await response.json()).toEqual({
    detail: [{ loc: place, msg: expect.any(String) as string, type: expect.any(String) as string, input }],
  });
  expect(actions.reply).not.toHaveBeenCalled();
});

it.each([
  ['a form that ends in the middle', raw(`${answerParts}${part('name="files"; filename="a"', 'cut')}--X\r\nConte`), 400],
  ['a form without a boundary', raw('x', 'multipart/form-data'), 400],
  ['a file of another field that ends in the middle', raw(`${answerParts}${part('name="other"; filename="a"', 'cut')}--X\r\nConte`), 400],
  ['another type', raw('question=2&text=hello', 'application/x-www-form-urlencoded'), 415],
  ['a text over 1 MiB', raw(`${part('name="question"', '2')}${part('name="text"', 'a'.repeat(MIB + 1))}--X--\r\n`), 400],
  ['over 1,000 files', raw(`${answerParts}${part('name="files"; filename="a"', 'b').repeat(1001)}--X--\r\n`), 400],
])('%s is refused, and nothing is kept', async (_case, init, status) => {
  const { app, actions } = pretendApi();

  const response = await app.request(REPLY, init);

  expect([response.status, await response.json()]).toEqual([status, { detail: expect.any(String) as string }]);
  expect(actions.reply).not.toHaveBeenCalled();
  expect(await leftFiles()).toEqual([]);
});

it('a missing session is named before the size of the files', async () => {
  const response = await pretendApi().app.request(`/api/sessions/${idOf(2)}/reply`, {
    method: 'POST',
    body: form(ANSWER, [fileOf(26 * MIB)]),
  });

  expect(response.status).toBe(404);
});

it('a refused reply leaves no file behind', async () => {
  const { app, actions } = pretendApi();
  actions.reply.mockRejectedValue(new InvalidValueError('The question is not current'));

  const response = await app.request(REPLY, { method: 'POST', body: form(ANSWER, [fileOf(10)]) });

  expect([response.status, await response.json()]).toEqual([409, { detail: 'The question is not current' }]);
  expect(await leftFiles()).toEqual([]);
});

it('a page that leaves during the upload leaves no file behind', async () => {
  const { app, actions, log } = pretendApi();
  const started = Promise.withResolvers<undefined>();
  const gone = Promise.withResolvers<undefined>();
  async function* body() {
    yield Buffer.from(`${answerParts}--X\r\nContent-Disposition: form-data; name="files"; filename="a"\r\n\r\nhalf`);
    started.resolve(undefined);
    await gone.promise;
    throw new Error('The page left');
  }
  const request = new Request(`http://localhost${REPLY}`, {
    method: 'POST',
    body: ReadableStream.from(body()),
    headers: { 'Content-Type': 'multipart/form-data; boundary=X' },
    duplex: 'half',
  });

  const answer = app.request(request);
  await started.promise;
  gone.resolve(undefined);

  expect((await answer).status).toBe(400);
  expect(actions.reply).not.toHaveBeenCalled();
  expect(log.error).not.toHaveBeenCalled();
  expect(await leftFiles()).toEqual([]);
});
