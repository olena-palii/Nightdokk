import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ExpectedError } from '../core/errors.ts';
import { codexLimitQuestion } from './codexLimits.ts';

const QUESTION = codexLimitQuestion('codex');
const RESET = 1_788_264_000;
const RESET_TIME = '2026-09-01T12:00:00.000Z';

const moment = fc.integer({ min: Date.UTC(2020) / 1000, max: Date.UTC(2100) / 1000 });
const timeOf = (seconds: number | null): string | null => (seconds === null ? null : new Date(seconds * 1000).toISOString());
const window = (usedPercent: number, windowDurationMins: number | null, resetsAt: number | null = RESET): object => ({
  usedPercent,
  windowDurationMins,
  resetsAt,
});
const answer = (rateLimits: unknown, result: object = {}): string => JSON.stringify({ id: 1, result: { rateLimits, ...result } });
const failure = (code: number, message: string): string => JSON.stringify({ id: 1, error: { code, message } });

describe("Codex's limits", () => {
  it('what is left is what was not used', () => {
    const fiveHours = fc.integer({ min: 0, max: 250 });
    fc.assert(
      fc.property(fiveHours, moment, fc.integer({ min: 0, max: 100 }), fc.option(moment), (used, resets, week, weekResets) => {
        const short = window(used, 300, resets);
        const long = window(week, 10080, weekResets);
        const five = { window_kind: '5h', remaining_pct: Math.max(0, 100 - used), resets_at: timeOf(resets) };
        const seven = { window_kind: '7d', remaining_pct: 100 - week, resets_at: timeOf(weekResets) };
        expect(QUESTION.readAnswer(answer({ primary: short, secondary: long }))).toEqual([five, seven]);
        expect(QUESTION.readAnswer(answer({ primary: long, secondary: short }))).toEqual([seven, five]);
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

  it('the reply to the greeting and notices are skipped', () => {
    expect(QUESTION.readAnswer(JSON.stringify({ id: 0, result: { userAgent: 'nightdokk/0.177.4' } }))).toBeNull();
    const notice = { method: 'account/rateLimits/updated', params: { rateLimits: null } };
    expect(QUESTION.readAnswer(JSON.stringify(notice))).toBeNull();
    expect(QUESTION.readAnswer('{"id": 1}')).toBeNull();
  });

  it('a window without a length is not guessed', () => {
    expect(QUESTION.readAnswer(answer({ primary: window(10, null), secondary: window(20, 10080) }))).toEqual([
      { window_kind: '7d', remaining_pct: 80, resets_at: RESET_TIME },
    ]);
  });

  it.each([{ usedPercent: '10' }, { usedPercent: true }, { usedPercent: -1 }, { resetsAt: 'x' }])(
    'a window that looks different is no answer: %o',
    (change) => {
      expect(QUESTION.readAnswer(answer({ primary: { ...window(10, 300), ...change } }))).toBeNull();
    },
  );

  it('a window of another length is left out', () => {
    expect(QUESTION.readAnswer(answer({ primary: window(10, 43200), secondary: window(20, 10080) }))).toEqual([
      { window_kind: '7d', remaining_pct: 80, resets_at: RESET_TIME },
    ]);
  });

  it('only the limit that agents use counts', () => {
    const agents = { limitId: 'codex', primary: window(10, 300) };
    const other = { limitId: 'codex_other', primary: window(99, 300) };
    const expected = [{ window_kind: '5h', remaining_pct: 90, resets_at: RESET_TIME }];
    expect(QUESTION.readAnswer(answer(other, { rateLimitsByLimitId: { codex: agents, codex_other: other } }))).toEqual(expected);
    expect(QUESTION.readAnswer(answer(agents, { rateLimitsByLimitId: null }))).toEqual(expected);
    expect(QUESTION.readAnswer(answer(other))).toEqual([]);
  });

  it('an account without limits gives an empty answer', () => {
    for (const account of ['chatgpt', 'codex account']) {
      expect(QUESTION.readAnswer(failure(-32600, `${account} authentication required to read rate limits`))).toEqual([]);
    }
    expect(QUESTION.readAnswer(answer({ primary: null, secondary: null }))).toEqual([]);
  });

  it.each([
    [-32603, 'failed to fetch codex rate limits'],
    [-32600, 'failed to load configuration'],
  ])('limits that could not be read are a failure, not an empty answer: %i %s', (code, message) => {
    expect(() => QUESTION.readAnswer(failure(code, message))).toThrow(`Codex could not read its usage limits: ${message}`);
    expect(() => QUESTION.readAnswer(failure(code, message))).toThrow(ExpectedError);
  });

  it('the question starts no turn', () => {
    expect(QUESTION.command).toEqual(['codex', 'app-server']);
    expect(QUESTION.input_lines).toEqual([
      '{"method": "initialize", "id": 0, "params": {"clientInfo": {"name": "nightdokk", "title": "Nightdokk", "version": "0"}}}',
      '{"method": "initialized"}',
      '{"method": "account/rateLimits/read", "id": 1}',
    ]);
  });
});
