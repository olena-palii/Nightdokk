import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { ExpectedError } from '../core/errors.ts';
import { InvalidDataError } from '../core/model.ts';
import { checksRemark } from '../core/runStages.ts';
import { ID } from '../test/samples.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { CheckLogFiles } from './checkLogs.ts';

const COMMIT = 'a'.repeat(40);

it('keeps the newest log of each commit of a run', async () => {
  const folder = temporaryFolder();
  const logs = new CheckLogFiles(folder);
  expect(await logs.read(ID, COMMIT)).toBeNull();
  await logs.write(ID, COMMIT, ['first']);
  await logs.write(ID, COMMIT, ['$ npm test', 'FAILED']);
  await logs.write(ID, 'b'.repeat(40), ['other']);
  expect(await logs.read(ID, COMMIT)).toBe('$ npm test\nFAILED\n');
  expect(fs.readdirSync(path.join(folder, ID)).sort()).toEqual([`${COMMIT}.log`, `${'b'.repeat(40)}.log`]);
});

it('a log of very long lines is written whole', async () => {
  const folder = temporaryFolder();
  const lines = ['first', '\u{1F600}'.repeat(700_000), '', 'x'.repeat(1_500_000), 'the end'];
  await new CheckLogFiles(folder).write(ID, COMMIT, lines);
  expect(fs.readFileSync(path.join(folder, ID, `${COMMIT}.log`), 'utf-8') === `${lines.join('\n')}\n`).toBe(true);
  await new CheckLogFiles(folder).write(ID, COMMIT, ['', 'second']);
  expect(fs.readFileSync(path.join(folder, ID, `${COMMIT}.log`), 'utf-8')).toBe('\nsecond\n');
  await new CheckLogFiles(folder).write(ID, COMMIT, []);
  expect(fs.readFileSync(path.join(folder, ID, `${COMMIT}.log`), 'utf-8')).toBe('\n');
});

it('the old log stays whole until the new one is complete', async () => {
  const folder = temporaryFolder();
  const logs = new CheckLogFiles(folder);
  await logs.write(ID, COMMIT, ['old']);
  const shown: string[] = [];
  function* lines(): Generator<string> {
    yield 'x'.repeat(2_000_000);
    shown.push(fs.readFileSync(path.join(folder, ID, `${COMMIT}.log`), 'utf-8'));
    throw new Error('cut off');
  }
  await expect(logs.write(ID, COMMIT, lines())).rejects.toThrow('cut off');
  expect([...shown, await logs.read(ID, COMMIT)]).toEqual(['old\n', 'old\n']);
  await logs.write(ID, COMMIT, ['new']);
  expect(await logs.read(ID, COMMIT)).toBe('new\n');
  expect(fs.readdirSync(path.join(folder, ID))).toEqual([`${COMMIT}.log`]);
});

it('reads line ends of every kind and broken bytes', async () => {
  const folder = temporaryFolder();
  fs.mkdirSync(path.join(folder, ID));
  fs.writeFileSync(path.join(folder, ID, `${COMMIT}.log`), Buffer.from([0x61, 13, 10, 0x62, 13, 0xff, 10]));
  expect(await new CheckLogFiles(folder).read(ID, COMMIT)).toBe('a\nb\n\uFFFD\n');
});

it.each([
  ['characters of four bytes', '\u{1F600}'],
  ['characters of three bytes', '\u20AC'],
  ['windows line ends', 'FAILED\r\n'],
])('the agent reads the same end of a long log as if all of it was read: %s', async (_, part) => {
  const folder = temporaryFolder();
  fs.mkdirSync(path.join(folder, ID));
  const file = path.join(folder, ID, `${COMMIT}.log`);
  for (const start of ['', 'a', 'ab', 'abc']) {
    const whole = `${start}${part.repeat(40_000)}the end\n`;
    fs.writeFileSync(file, whole);
    const shown = checksRemark(COMMIT, await new CheckLogFiles(folder).read(ID, COMMIT));
    expect(shown).toBe(checksRemark(COMMIT, whole.replaceAll('\r\n', '\n')));
    expect(shown).toContain('<check-log>\n…\n');
  }
});

it('a log that is larger than the memory for one text is still shown', async () => {
  const folder = temporaryFolder();
  fs.mkdirSync(path.join(folder, ID));
  const file = path.join(folder, ID, `${COMMIT}.log`);
  fs.writeFileSync(file, '');
  fs.truncateSync(file, 1024 ** 3);
  fs.appendFileSync(file, 'the end\n');
  const log = await new CheckLogFiles(folder).read(ID, COMMIT);
  expect(log?.endsWith('the end\n')).toBe(true);
  expect(log?.length).toBeLessThan(100_000);
});

it('a log that cannot be read is missing, and one that cannot be written is an error', async () => {
  const folder = temporaryFolder();
  fs.mkdirSync(path.join(folder, ID, `${COMMIT}.log`), { recursive: true });
  const logs = new CheckLogFiles(folder);
  expect(await logs.read(ID, COMMIT)).toBeNull();
  await expect(logs.write(ID, COMMIT, ['line'])).rejects.toThrow(ExpectedError);
});

it.each([
  ['../..', COMMIT],
  [ID, '../../secret'],
])('a path is made only of an id and a commit: %s, %s', async (runId, commit) => {
  const folder = temporaryFolder();
  const logs = new CheckLogFiles(folder);
  await expect(logs.read(runId, commit)).rejects.toThrow(InvalidDataError);
  await expect(logs.write(runId, commit, ['line'])).rejects.toThrow(InvalidDataError);
  expect(fs.readdirSync(folder)).toEqual([]);
});
