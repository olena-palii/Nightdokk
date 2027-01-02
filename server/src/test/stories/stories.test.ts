import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { Gzip } from 'node:zlib';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { NormalForm } from './answers.ts';
import { startNewServer } from './newServer.ts';
import { playStory } from './playStory.ts';
import { readResult, readShared, readStory, readWaiting, resultNames, storyNames } from './story.ts';

const NAMES = storyNames();
const WAITING = readWaiting();
const LONGEST_STORY_MS = 30_000;
const TURNS_OF_A_SLOW_COMPUTER = 1000;
const MOVED = path.join(import.meta.dirname, '../../../moved');
const PLAN = 'B2 D1 D2 D3 D4 E1 E2 E3 E4 E5 E6 E7 E8 N1 P1 P2 R1 R2 R3 R4 R5 S1 S2 U1 U2 V1 V2'.split(' ');
const isFinished = (piece: string): boolean => existsSync(path.join(MOVED, `${piece}.txt`));

async function turnsOf(count: number): Promise<void> {
  for (let turn = 0; turn < count; turn += 1) await nextTurn();
}

async function playsAsExpected(name: string): Promise<void> {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'nightdokk-story-')));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  const story = readStory(name);
  const expected = readResult(story.differs === undefined ? 'results' : 'new-server', name);
  expect(await playStory(story, folder, startNewServer)).toEqual(expected);
}

describe('the stories for both servers', () => {
  it.each(['results', 'new-server'] as const)('have a result for every step in %s', (folder) => {
    expect(resultNames(folder)).not.toEqual([]);
    for (const name of resultNames(folder)) {
      expect(
        readResult(folder, name).map(({ step }) => step),
        name,
      ).toEqual(readStory(name).steps);
    }
  });

  it('each have a result of Python', () => {
    expect(NAMES).toContain('a-run-to-its-end');
    expect(resultNames('results')).toEqual(NAMES);
  });

  it('have a result of their own for the new server exactly if they differ on purpose', () => {
    expect(resultNames('new-server')).toEqual(NAMES.filter((name) => readStory(name).differs !== undefined));
    for (const name of resultNames('new-server')) expect(readResult('new-server', name), name).not.toEqual(readResult('results', name));
  });

  it('wait only for pieces that are not finished', () => {
    expect(NAMES).toEqual(expect.arrayContaining([...WAITING.keys()]));
    for (const [name, pieces] of WAITING) {
      expect(PLAN, `${name}: a piece that is not in the plan`).toEqual(expect.arrayContaining(pieces));
      expect(
        pieces.filter((piece) => !isFinished(piece)),
        `${name}: all its pieces are finished, so take it off waiting.txt`,
      ).not.toEqual([]);
    }
  });

  it.each(NAMES.filter((name) => !WAITING.has(name)))('%s', { timeout: LONGEST_STORY_MS }, playsAsExpected);

  it('do not go on while a log is still being compressed', { timeout: LONGEST_STORY_MS }, async () => {
    const compress = Reflect.get(Gzip.prototype, '_transform');
    onTestFinished(() => void (Gzip.prototype._transform = compress));
    const slowed = vi.fn();
    Gzip.prototype._transform = function (chunk, encoding, done) {
      slowed();
      compress.call(this, chunk, encoding, (...result) => {
        void turnsOf(TURNS_OF_A_SLOW_COMPUTER).then(() => done(...result));
      });
    };
    await playsAsExpected('github-closed-by-hand-while-the-agent-works');
    expect(slowed).toHaveBeenCalled();
  });
});

it('answers get the same names in both languages', () => {
  const cases = readShared('normal-form') as { about: string; values: unknown[]; normal: unknown[] }[];
  expect(cases).not.toEqual([]);
  for (const { about, values, normal } of cases) {
    const form = new NormalForm('/tmp/story');
    expect(
      values.map((value) => form.of(value)),
      about,
    ).toEqual(normal);
  }
});
