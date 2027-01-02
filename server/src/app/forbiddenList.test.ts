import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { InvalidValueError } from '../core/errors.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { readForbiddenPhrases } from './forbiddenList.ts';

const listed = (file: string) => readForbiddenPhrases({ NIGHTDOKK_FORBIDDEN_PHRASES: file });

it('reads the phrases of the list, also through a link', async () => {
  const folder = temporaryFolder();
  const file = path.join(folder, 'list.txt');
  writeFileSync(file, '# names\nacme corp\n');
  symlinkSync(file, path.join(folder, 'link.txt'));
  for (const name of ['list.txt', 'link.txt']) {
    const phrases = await listed(path.join(folder, name));
    expect(phrases.mentions('We use Acme-Corp here')).toEqual([{ phrase: 'acme corp', line: 1 }]);
  }
});

it('nothing is forbidden when there is no file', async () => {
  const folder = temporaryFolder();
  const file = path.join(folder, 'file');
  const loop = path.join(folder, 'loop');
  writeFileSync(file, 'acme');
  symlinkSync(loop, loop);
  for (const none of [path.join(folder, 'missing'), path.join(file, 'below'), loop, folder, '/dev/null']) {
    expect((await listed(none)).rules, none).toEqual([]);
  }
});

it('a list that cannot be read is an error and never an empty list', async () => {
  const folder = temporaryFolder();
  const closed = path.join(folder, 'closed.txt');
  writeFileSync(closed, 'acme');
  chmodSync(closed, 0);
  await expect(listed(closed)).rejects.toMatchObject({ code: 'EACCES' });
  const inside = path.join(folder, 'folder');
  mkdirSync(inside, { mode: 0 });
  onTestFinished(() => chmodSync(inside, 0o700));
  await expect(listed(path.join(inside, 'list.txt'))).rejects.toMatchObject({ code: 'EACCES' });
  const damaged = path.join(folder, 'damaged.txt');
  writeFileSync(damaged, Uint8Array.of(0xff));
  await expect(listed(damaged)).rejects.toBeInstanceOf(InvalidValueError);
});
