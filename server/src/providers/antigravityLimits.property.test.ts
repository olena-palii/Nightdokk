import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { env } from 'node:process';
import fc from 'fast-check';
import { describe, expect, it, onTestFinished } from 'vitest';
import { ExpectedError } from '../core/errors.ts';
import { antigravityLimitQuestion } from './antigravityLimits.ts';

const QUESTION = antigravityLimitQuestion('agy');
const RESET = '2026-09-01T12:00:00+00:00';
const HALF = [{ window_kind: '5h', remaining_pct: 50, resets_at: '2026-09-01T12:00:00.000Z' }];

const date = fc.date({ min: new Date('2020-01-01'), max: new Date('2100-01-01'), noInvalidDate: true });
const moment = fc.tuple(date, fc.nat(999)).map(([read, microseconds]) => ({
  printed: `${read.toISOString().slice(0, -1)}${String(microseconds).padStart(3, '0')}+00:00`,
  read: read.toISOString(),
}));
const fraction = fc.double({ min: 0, max: 1, noNaN: true });
const bucket = (window: string, left: unknown, other: object = {}): object => ({
  id: `gemini-${window}`,
  name: 'Limit Remaining',
  window,
  remaining_fraction: left,
  reset_time: RESET,
  ...other,
});
const answerWith = (groups: readonly object[], status = 'SUCCESS'): string =>
  JSON.stringify({ status, command: { name: 'usage', data: { groups } } });
const answer = (...buckets: readonly object[]): string => answerWith(buckets.map((found) => ({ name: 'Models', buckets: [found] })));
const withoutBuckets = (description: unknown): string => answerWith([{ name: 'Models', description, buckets: null }]);

describe("Antigravity's limits", () => {
  it('what is left is the fraction as a percentage', () => {
    fc.assert(
      fc.property(fraction, moment, fraction, moment, (fiveHours, resets, week, weekResets) => {
        const line = answer(
          bucket('5h', fiveHours, { reset_time: resets.printed }),
          bucket('weekly', week, { reset_time: weekResets.printed }),
        );
        expect(QUESTION.readAnswer(line)).toEqual([
          { window_kind: '5h', remaining_pct: fiveHours * 100 + 0, resets_at: resets.read },
          { window_kind: '7d', remaining_pct: week * 100 + 0, resets_at: weekResets.read },
        ]);
      }),
    );
  });

  it('other output is never taken for an answer', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ unit: 'binary' }), fc.json()), (line) => {
        expect(QUESTION.readAnswer(line)).toBeNull();
      }),
    );
  });

  it('only the common limits of the default model count', () => {
    const line = answer(
      bucket('5h', 0.5),
      bucket('weekly', 0.25, { id: 'gemini-argon-wtu-weekly' }),
      bucket('5h', 0.1, { id: '3p-5h' }),
      { id: 'future', window: {}, remaining_fraction: 'unknown' },
      bucket('weekly', 0.1, { disabled: true }),
    );
    expect(QUESTION.readAnswer(line)).toEqual(HALF);
  });

  it.each([
    ...[null, '0.5', true, 1.01, -0.1].map((left) => bucket('5h', left)),
    bucket('weekly', 0.5, { id: 'gemini-5h' }),
    bucket('5h', 0.5, { reset_time: 'tomorrow' }),
    bucket('5h', 0.5, { id: 5 }),
    { window: '5h', remaining_fraction: 0.5 },
  ])('a limit that looks different is no answer: %o', (different) => {
    expect(QUESTION.readAnswer(answer(different))).toBeNull();
  });

  it('a window that has not started has no reset', () => {
    const line = answer(bucket('5h', 1, { reset_time: '1970-01-01T00:00:00+00:00' }));
    expect(QUESTION.readAnswer(line)).toEqual([{ window_kind: '5h', remaining_pct: 100, resets_at: null }]);
  });

  it('an account without these limits gives an empty answer', () => {
    const signedOut = 'Error: Please sign in to view account usage. Launch the CLI without arguments.';
    expect(QUESTION.readAnswer(signedOut)).toEqual([]);
    expect(QUESTION.readAnswer(answer({ id: 'gemini-a', remaining_fraction: 1 }))).toEqual([]);
  });

  it('an account whose administrator sees the usage has no limits to show', () => {
    expect(QUESTION.readAnswer(withoutBuckets('Please contact your administrator for usage details.'))).toEqual([]);
  });

  it('an explanation in another form is no answer', () => {
    expect(QUESTION.readAnswer(withoutBuckets({ text: 'Contact your administrator for usage details.' }))).toBeNull();
  });

  it.each([answer(), withoutBuckets(null), withoutBuckets('Gemini')])('an unexplained empty answer is a failure: %s', (line) => {
    expect(() => QUESTION.readAnswer(line)).toThrow(`Antigravity answered without any usage limits: ${line}`);
    expect(() => QUESTION.readAnswer(line)).toThrow(ExpectedError);
  });

  it('an answer that reports a failure is no answer', () => {
    expect(QUESTION.readAnswer(answerWith([{ buckets: [bucket('5h', 0.5)] }], 'ERROR'))).toBeNull();
  });

  it.each([undefined, 2])('the program may spread its answer over lines: %s', (indent) => {
    const printed = JSON.stringify(JSON.parse(answer(bucket('5h', 0.5))), null, indent);
    const folder = mkdtempSync(path.join(tmpdir(), 'nightdokk-'));
    onTestFinished(() => {
      rmSync(folder, { recursive: true });
    });
    const program = path.join(folder, 'agy');
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the folder of this test
    writeFileSync(program, `#!/bin/sh\n[ "$*" = 'usage --json' ] && cat <<'E'\n${printed}\nE\n`, { mode: 0o755 });
    expect(QUESTION.command.slice(0, 2)).toEqual(['/bin/sh', '-c']);
    const searched = { ...env, PATH: `${folder}:${env.PATH ?? ''}` };
    const output = execFileSync('/bin/sh', QUESTION.command.slice(1), { encoding: 'utf8', env: searched });
    expect(output).not.toContain('\n');
    expect(QUESTION.readAnswer(output)).toEqual(HALF);
  });
});
