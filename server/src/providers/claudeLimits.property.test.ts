import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ExpectedError } from '../core/errors.ts';
import { claudeLimitQuestion } from './claudeLimits.ts';

const QUESTION = claudeLimitQuestion('claude');
const ASKED = JSON.parse(QUESTION.input_lines.join('')) as { request_id: string; request: unknown };

const date = fc.date({ min: new Date('2020-01-01'), max: new Date('2100-01-01'), noInvalidDate: true });
const moment = fc.tuple(date, fc.nat(999)).map(([read, microseconds]) => ({
  printed: `${read.toISOString().slice(0, -1)}${String(microseconds).padStart(3, '0')}+00:00`,
  read: read.toISOString(),
}));
const answer = (rateLimits: unknown, reply: object = {}): string => {
  const response = { rate_limits_available: rateLimits !== null, rate_limits: rateLimits };
  const fields = { subtype: 'success', request_id: ASKED.request_id, response };
  return JSON.stringify({ type: 'control_response', response: { ...fields, ...reply } });
};

describe("Claude's limits", () => {
  it('what is left is what was not used', () => {
    const used = fc.double({ min: 0, max: 250, noNaN: true });
    fc.assert(
      fc.property(used, moment, fc.integer({ min: 0, max: 100 }), fc.option(moment), (fiveHours, resets, week, later) => {
        const line = answer({
          five_hour: { utilization: fiveHours, resets_at: resets.printed },
          seven_day: { utilization: week, resets_at: later?.printed ?? null },
          seven_day_opus: null,
        });
        expect(QUESTION.readAnswer(line)).toEqual([
          { window_kind: '5h', remaining_pct: Math.max(0, 100 - fiveHours), resets_at: resets.read },
          { window_kind: '7d', remaining_pct: 100 - week, resets_at: later?.read ?? null },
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

  it('an account without these limits gives an empty answer', () => {
    expect(QUESTION.readAnswer(answer(null))).toEqual([]);
    expect(QUESTION.readAnswer(answer({ five_hour: null, seven_day: {} }))).toEqual([]);
  });

  it.each([{ subtype: 'error', response: null }, { response: { rate_limits_available: true, rate_limits: null } }])(
    'limits that could not be read are a failure, not an empty answer: %o',
    (reply) => {
      expect(() => QUESTION.readAnswer(answer(null, reply))).toThrow('Claude could not read its usage limits: {');
      expect(() => QUESTION.readAnswer(answer(null, reply))).toThrow(ExpectedError);
    },
  );

  it('an answer to another request is skipped', () => {
    const windows = { five_hour: { utilization: 10, resets_at: null } };
    expect(QUESTION.readAnswer(answer(windows, { request_id: 'other' }))).toBeNull();
    expect(QUESTION.readAnswer(answer(windows))).toEqual([{ window_kind: '5h', remaining_pct: 90, resets_at: null }]);
  });

  it('the question starts no turn and loads no settings of an agent', () => {
    expect(ASKED.request).toEqual({ subtype: 'get_usage' });
    expect(QUESTION.command[0]).toBe('claude');
    expect(QUESTION.command[QUESTION.command.indexOf('--setting-sources') + 1]).toBe('');
    expect(QUESTION.command).toContain('--strict-mcp-config');
  });

  it.each([{ utilization: '10' }, { utilization: true }, { utilization: -1 }, { utilization: 10, resets_at: 1_784_000_000 }])(
    'a window that looks different is no answer: %o',
    (window) => {
      expect(QUESTION.readAnswer(answer({ five_hour: window }))).toBeNull();
    },
  );

  it.each([
    '2027-01-01 12:00:00Z',
    '2027-01-01t12:00:00z',
    '2027-01-01T12:00Z',
    '2027-01-01T13:00:00+0100',
    '2027-01-01T12:00:00,000000+00:00',
  ])('reads a reset time in the other ISO forms that Python takes: %s', (resetsAt) => {
    const line = answer({ five_hour: { utilization: 10, resets_at: resetsAt } });
    expect(QUESTION.readAnswer(line)).toEqual([{ window_kind: '5h', remaining_pct: 90, resets_at: '2027-01-01T12:00:00.000Z' }]);
  });
});
