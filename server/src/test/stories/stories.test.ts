import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { NormalForm } from './answers.ts';
import { startNewServer } from './newServer.ts';
import { playStory } from './playStory.ts';
import { readResult, readShared, readStory, readWaiting, resultNames, storyNames } from './story.ts';

const NAMES = storyNames();
const WAITING = readWaiting();
const MOVED = path.join(import.meta.dirname, '../../../moved');
const isFinished = (piece: string): boolean => existsSync(path.join(MOVED, `${piece}.txt`));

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
      expect(
        pieces.filter((piece) => !isFinished(piece)),
        `${name}: all its pieces are finished, so take it off waiting.txt`,
      ).not.toEqual([]);
    }
  });

  it.each(NAMES.filter((name) => !WAITING.has(name)))('%s', async (name) => {
    const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'nightdokk-story-')));
    onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
    const story = readStory(name);
    const expected = readResult(story.differs === undefined ? 'results' : 'new-server', name);
    expect(await playStory(story, folder, startNewServer)).toEqual(expected);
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
