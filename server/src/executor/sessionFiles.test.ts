import { Buffer } from 'node:buffer';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { ExecutorFailedError, NoSuchArtifactError } from '../core/errors.ts';
import { run, startedNode } from '../test/realExecutor.ts';
import { ID, idOf } from '../test/samples.ts';
import { temporaryFolder } from '../test/storedSession.ts';

const MIB = 1024 * 1024;
const SAVED = 'reports/week/PLAN.md';

async function session() {
  const node = await startedNode();
  await node.files.createFolders(ID);
  return { ...node, folder: path.join(node.data, 'artifacts', ID) };
}

function linkInsteadOf(name: string): void {
  renameSync(name, `${name}-elsewhere`);
  symlinkSync(`${name}-elsewhere`, name);
}

it.each<[string, (folder: string, file: string) => void]>([
  ['a link to the file', (_, file) => linkInsteadOf(file)],
  ['a link to its folder', (_, file) => linkInsteadOf(path.dirname(file))],
  ['a link to the folder above', (folder) => linkInsteadOf(path.join(folder, 'reports'))],
  ['a link to the folder of the session', (folder) => linkInsteadOf(folder)],
  [
    'a pipe',
    (_, file) => {
      rmSync(file);
      run(path.dirname(file), 'mkfifo', file);
    },
  ],
  [
    'a folder',
    (_, file) => {
      rmSync(file);
      mkdirSync(file);
    },
  ],
])('a download opens only a regular file and follows no link: %s', async (_, replace) => {
  const { files, folder } = await session();
  const file = path.join(folder, SAVED);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, 'the plan');
  const wanted = { session: ID, path: SAVED, offset: 0, size: 100 };
  const piece = await files.readArtifact(wanted);
  expect([Buffer.from(piece.content).toString(), piece.is_last]).toEqual(['the plan', true]);

  replace(folder, file);

  await expect(files.readArtifact(wanted)).rejects.toBeInstanceOf(ExecutorFailedError);
});

it.each(['/etc/hosts', '../other/secret', 'reports/../../other/secret', '', '.'])(
  'reads nothing outside the folder of a session: %j',
  async (name) => {
    const { files, data } = await session();
    mkdirSync(path.join(data, 'artifacts', 'other'));
    writeFileSync(path.join(data, 'artifacts', 'other', 'secret'), 'secret');
    const wanted = { session: ID, path: name, offset: 0, size: 100 };
    await expect(files.readArtifact(wanted)).rejects.toThrow('Not the name of a file inside the folder');
  },
);

it('says when a file or its folder does not exist', async () => {
  const { files } = await session();
  for (const [owner, name] of [
    [ID, 'missing.txt'],
    [ID, 'missing/file.txt'],
    [idOf(2), 'missing.txt'],
  ] as const) {
    const wanted = { session: owner, path: name, offset: 0, size: 1 };
    await expect(files.readArtifact(wanted)).rejects.toBeInstanceOf(NoSuchArtifactError);
  }
});

it('reads a file in pieces, and shows with the version that it changed', async () => {
  const { files, folder } = await session();
  const file = path.join(folder, 'notes');
  writeFileSync(file, Buffer.from([0, 255, 10, 13, 128]));
  const read = (offset: number) => files.readArtifact({ session: ID, path: 'notes', offset, size: 2 });
  const pieces = [await read(0), await read(2), await read(4)];
  expect(Buffer.concat(pieces.map(({ content }) => content))).toEqual(Buffer.from([0, 255, 10, 13, 128]));
  expect(pieces.map((each) => each.is_last)).toEqual([false, false, true]);
  expect(new Set(pieces.map(({ version }) => version)).size).toBe(1);

  writeFileSync(`${file}.new`, Buffer.from([1, 2, 3, 4, 5]));
  renameSync(`${file}.new`, file);
  expect((await read(4)).version).not.toBe(pieces[0]?.version);
});

it.each([0, 5, MIB, 2 * MIB + 5])('writes an attachment of %i bytes as it is, and removes it', async (size) => {
  const { files, folder } = await session();
  const content = Buffer.alloc(size, 'ї0123456789\u0000');
  await files.writeAttachment({ session: ID, name: 'my ї.bin', content });
  const file = path.join(folder, 'my ї.bin');
  expect(readFileSync(file).equals(content)).toBe(true);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  await files.removeAttachment(ID, 'my ї.bin');
  expect(existsSync(file)).toBe(false);
  await files.removeAttachment(ID, 'my ї.bin');
});

it('never writes over a file, through a link or outside the folder', async () => {
  const { files, folder, data } = await session();
  const outside = path.join(data, 'outside');
  writeFileSync(outside, 'mine');
  writeFileSync(path.join(folder, 'taken'), 'mine');
  symlinkSync(outside, path.join(folder, 'linked'));
  const content = Buffer.from('new');
  for (const name of ['taken', 'linked', '../../outside', '..', '']) {
    await expect(files.writeAttachment({ session: ID, name, content })).rejects.toBeInstanceOf(ExecutorFailedError);
  }
  await expect(files.removeAttachment(ID, '../../outside')).rejects.toThrow('Upload name must be a filename');
  expect([readFileSync(outside, 'utf8'), readFileSync(path.join(folder, 'taken'), 'utf8')]).toEqual(['mine', 'mine']);
  expect(readdirSync(path.join(data, 'uploads', ID))).toEqual([]);
});

it('gives an attachment its name only after the last piece, and refuses a second one of that name', async () => {
  const { connection, folder, data } = await session();
  const upload = path.join(data, 'uploads', ID, 'notes');
  const write = (offset: number, content: string, isLast = false) =>
    connection.call('files.write_attachment', {
      session: ID,
      name: 'notes',
      offset,
      content: Buffer.from(content).toString('base64'),
      is_last: isLast,
    });
  await write(0, 'one');
  await expect(write(0, 'two')).rejects.toThrow('File exists');
  await write(3, 'two');
  await expect(write(3, 'two')).rejects.toThrow('The attachment changed while it was written');
  expect(readdirSync(folder)).toEqual([]);
  linkInsteadOf(upload);
  await expect(write(6, 'three')).rejects.toMatchObject({ kind: 'failed' });
  renameSync(`${upload}-elsewhere`, upload);
  await write(6, 'three', true);
  expect(readFileSync(path.join(folder, 'notes'), 'utf8')).toBe('onetwothree');
  expect(readdirSync(path.dirname(upload))).toEqual([]);
});

it('gives the artifacts of a session to the next one, without its log, and deletes them', async () => {
  const { files, folder, data } = await session();
  const next = idOf(2);
  await files.createFolders(next);
  mkdirSync(path.join(folder, 'reports'));
  writeFileSync(path.join(folder, 'reports', 'PLAN.md'), 'the plan');
  writeFileSync(path.join(folder, 'stream.jsonl'), 'a log');
  await files.copyArtifacts(ID, next);
  await files.deleteArtifacts(ID);
  await files.deleteArtifacts(ID);
  const target = path.join(data, 'artifacts', next);
  expect(existsSync(folder)).toBe(false);
  expect(readdirSync(target)).toEqual(['reports']);
  expect(readFileSync(path.join(target, 'reports', 'PLAN.md'), 'utf8')).toBe('the plan');
});

it('leaves a link in place of the artifacts alone', async () => {
  const { files, data } = await startedNode();
  const elsewhere = temporaryFolder();
  writeFileSync(path.join(elsewhere, 'kept.txt'), 'kept');
  const linked = path.join(data, 'artifacts', ID);
  symlinkSync(elsewhere, linked);
  await files.deleteArtifacts(ID);
  expect(readFileSync(path.join(linked, 'kept.txt'), 'utf8')).toBe('kept');
});
