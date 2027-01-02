import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { NOW } from '../test/samples.ts';
import { create } from './model.ts';
import { failedLog, judge, judgeWait } from './pullRequestChecks.ts';
import { type CheckOutcome, type CheckResult, Judgement, type PullRequestReading, Verdict } from './pullRequests.ts';
import { linesOf } from './lines.ts';
import { countCharacters } from './text.ts';
import { later } from './time.ts';

const COMMIT = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const aCheck = (name: string, outcome: CheckOutcome, url: string | null = null): CheckResult => ({
  name,
  outcome,
  url,
  may_be_required: true,
});
const READING: PullRequestReading = {
  state: 'open',
  head: COMMIT,
  has_conflict: false,
  checks: [],
  all_listed: true,
  required: [],
  title: '',
  merged_as: null,
};

const names = fc.constantFrom('build', 'lint', 'tests');
const outcomes = fc.constantFrom<CheckOutcome[]>('passed', 'failed', 'broken', 'pending');
const readings: fc.Arbitrary<PullRequestReading> = fc.record({
  state: fc.constantFrom('open', 'closed', 'merged'),
  head: fc.constantFrom(COMMIT, OTHER),
  has_conflict: fc.constantFrom(true, false, null),
  checks: fc
    .uniqueArray(fc.tuple(names, outcomes), { maxLength: 4, selector: ([name]) => name })
    .map((found) => found.map(([name, outcome]) => aCheck(name, outcome))),
  all_listed: fc.boolean(),
  required: fc.uniqueArray(names),
  title: fc.constant(''),
  merged_as: fc.constant(null),
});
const openReadings = readings.map((reading): PullRequestReading => ({ ...reading, state: 'open', head: COMMIT, has_conflict: false }));
const waits = fc.nat({ max: 5 * HOUR });
const verdictOf = (reading: PullRequestReading, waited: number): Verdict => judge(reading, COMMIT, waited).verdict;

describe('the verdict', () => {
  it('only a complete green answer for the commit passes', () => {
    fc.assert(
      fc.property(readings, waits, (reading, waited) => {
        const reported = new Set(reading.checks.map(({ name }) => name));
        const isGreen =
          reading.state === 'open' &&
          reading.head === COMMIT &&
          reading.has_conflict === false &&
          reading.all_listed &&
          reading.checks.length > 0 &&
          reading.checks.every(({ outcome }) => outcome === 'passed') &&
          reading.required.every((name) => reported.has(name));
        expect(verdictOf(reading, waited) === 'passed').toBe(isGreen);
      }),
    );
  });

  it('checks are judged only when all of them ended', () => {
    fc.assert(
      fc.property(openReadings, waits, (reading, waited) => {
        if (reading.all_listed && reading.checks.every(({ outcome }) => outcome !== 'pending')) return;
        const late = reading.checks.some(({ outcome }) => outcome === 'failed') ? 'failed' : 'silent';
        expect(verdictOf(reading, waited)).toBe(waited >= 2 * HOUR ? late : 'waiting');
      }),
    );
  });

  it('nobody waits for ever for checks', () => {
    fc.assert(
      fc.property(openReadings, (reading) => {
        expect(verdictOf(reading, 2 * HOUR)).not.toBe('waiting');
      }),
    );
  });

  it('a pull request that ended says so whatever else is true', () => {
    fc.assert(
      fc.property(readings, waits, (reading, waited) => {
        const verdict = verdictOf(reading, waited);
        if (reading.state === 'open') expect(['closed', 'merged']).not.toContain(verdict);
        else expect(verdict).toBe(reading.state);
      }),
    );
  });

  it('a conflict is told before the checks end', () => {
    fc.assert(
      fc.property(openReadings, waits, (reading, waited) => {
        const judgement = judge({ ...reading, has_conflict: true }, COMMIT, waited);
        const hasFailed = verdictOf(reading, 0) === 'failed';
        expect(judgement.conflict).toBe(true);
        expect(judgement.verdict).toBe(hasFailed ? 'failed' : 'conflict');
      }),
    );
  });

  it('the failed checks are named and win over broken ones', () => {
    const checks = [aCheck('tests', 'failed'), aCheck('deploy', 'broken'), aCheck('build', 'failed'), aCheck('lint', 'passed')];
    const judgement = judge({ ...READING, checks, required: ['lint'] }, COMMIT, 0);
    expect(judgement).toEqual({ verdict: 'failed', checks: ['build', 'tests'], passed: 1, total: 4, conflict: false });
  });

  it('an unexpected commit is told only after 5 minutes', () => {
    const reading = { ...READING, head: OTHER, checks: [aCheck('tests', 'passed')] };
    expect(verdictOf(reading, 4 * MINUTE)).toBe('waiting');
    expect(judge(reading, COMMIT, 5 * MINUTE)).toEqual(create(Judgement, { verdict: 'other_head' }));
  });

  it('a project without checks is told after 15 minutes', () => {
    expect(verdictOf(READING, 14 * MINUTE)).toBe('waiting');
    expect(verdictOf(READING, 15 * MINUTE)).toBe('no_checks');
  });

  it('a check that cannot be the required one does not stand in for it', () => {
    const checks = [{ ...aCheck('tests', 'passed'), may_be_required: false }];
    expect(judge({ ...READING, checks, required: ['tests'] }, COMMIT, 0)).toMatchObject({ verdict: 'waiting', checks: ['tests'] });
  });

  it('a failed check waits until github knows about a conflict', () => {
    const reading = { ...READING, has_conflict: null, checks: [aCheck('tests', 'failed')] };
    expect(verdictOf(reading, 5 * MINUTE)).toBe('waiting');
    expect(verdictOf(reading, 2 * HOUR)).toBe('failed');
    const without = { ...reading, checks: [] };
    expect(verdictOf(without, 2 * HOUR)).toBe('no_checks');
    expect(verdictOf({ ...without, required: ['tests'], all_listed: false }, 2 * HOUR)).toBe('silent');
  });
});

it('the wait starts again only when the last answer no longer holds', () => {
  const verdicts = fc.option(fc.constantFrom(...Verdict.options));
  fc.assert(
    fc.property(readings, verdicts, waits, (reading, before, waited) => {
      const now = later(NOW, waited);
      const judgement = before === null ? null : create(Judgement, { verdict: before });
      const found = judgeWait(reading, { commit: COMMIT, since: NOW, judgement }, now);
      const late = judge(reading, COMMIT, waited);
      const isStillLate = before !== null && ['other_head', 'no_checks', 'silent'].includes(before) && late.verdict === before;
      const goesOn = before === null || before === 'waiting' || isStillLate || (before === 'silent' && late.verdict === 'failed');
      expect(found).toEqual(goesOn ? { judgement: late, since: NOW } : { judgement: judge(reading, COMMIT, 0), since: now });
    }),
  );
});

describe('the log', () => {
  const lineLists = fc.array(fc.constantFrom('ok', '##[error]boom', '2027-01-01T00:00:00.1Z after', '😀'));

  it('a log names every failed check and stays short', () => {
    fc.assert(
      fc.property(fc.array(lineLists, { minLength: 1, maxLength: 5 }), fc.nat({ max: 400 }), (logs, more) => {
        const failed = logs.map((lines, index) => ({
          check: aCheck(`check ${String(index)}`, 'failed'),
          log: Array.from({ length: more }, () => lines)
            .flat()
            .join('\n'),
        }));
        const text = failedLog(failed);
        expect(failed.every(({ check }) => text.includes(`The check ${check.name} failed.`))).toBe(true);
        expect(countCharacters(text)).toBeLessThanOrEqual(10_000 + 200 * failed.length);
        expect(text).not.toContain('2027-01-01T');
      }),
    );
  });

  it('a log ends at its last error and keeps what led to it', () => {
    const tests = aCheck('tests', 'failed', 'https://example.test/1');
    const error = '2027-01-01T10:00:01Z ##[error]it broke';
    const log = `2027-01-01T10:00:00.123Z \x1b[31mred\x1b[0m\n${error}\nclean up`;
    const failed = [
      { check: tests, log },
      { check: aCheck('lint', 'failed'), log: '' },
    ];
    expect(failedLog(failed)).toBe(
      'The check tests failed. https://example.test/1\nred\n##[error]it broke\n\n' +
        'The check lint failed. It has no page.\nIts log is not available.',
    );
  });

  const wholeLogRead = (log: string, limit: number): string => {
    const clean = log
      .replace(/(?<![^\n])\ufeff?\d{4}-\d\d-\d\dT[\d:.]+Z ?/g, '')
      .replaceAll('\x1b', '\ue000')
      .replace(/\ue000\[[0-9;]*[A-Za-z]/g, '')
      .replaceAll('\ue000', '\x1b');
    const lines = linesOf(clean);
    const lastError = lines.findLastIndex((line) => line.startsWith('##[error]'));
    const text = Array.from((lastError === -1 ? lines : lines.slice(0, lastError + 1)).join('\n'));
    return text.length <= limit ? text.join('') : `…${text.slice(text.length - limit).join('')}`;
  };

  it('a log that is read from its end shows the same as one that is read as a whole', () => {
    const part = fc.constantFrom(
      '\n',
      '\n',
      '\r',
      '\r\n',
      '##[error]',
      '##',
      '…',
      '[error]',
      'boom',
      '😀',
      '\x1b[31m',
      '\x1b',
      '2027-01-01T00:00:00.1Z ',
      '\ufeff',
    );
    fc.assert(
      fc.property(fc.array(part, { maxLength: 60 }), fc.constantFrom(1, 400, 1000, 2500), (parts, checks) => {
        const log = parts.join('');
        const others = Array.from({ length: checks - 1 }, () => ({ check: aCheck('x', 'failed'), log: '' }));
        const shown = failedLog([{ check: aCheck('tests', 'failed'), log }, ...others]).split('\n\nThe check x failed.')[0];
        const expected = wholeLogRead(log, Math.floor(10_000 / checks)) || 'Its log is not available.';
        expect(shown).toBe(`The check tests failed. It has no page.\n${expected}`);
      }),
      { numRuns: 500 },
    );
  });

  it('a line that only mentions an error does not hide the last real one', () => {
    const log = `##[error]it broke\n${'it printed ##[error] here\n'.repeat(5000)}`;
    expect(failedLog([{ check: aCheck('tests', 'failed'), log }])).toBe('The check tests failed. It has no page.\n##[error]it broke');
  });

  it('a log has an end also when there are more failed checks than characters to show', () => {
    const failed = Array.from({ length: 10_001 }, () => ({ check: aCheck('x', 'failed'), log: 'boom' }));
    expect(failedLog(failed).split('\n\n')).toEqual(failed.map(() => 'The check x failed. It has no page.\n…'));
  });

  it('an error far from the end is found, also with a color inside its marker', () => {
    const log = `start\n##\x1b[1m[error]it broke\n${'clean up\n'.repeat(20_000)}`;
    expect(failedLog([{ check: aCheck('tests', 'failed'), log }])).toBe(
      'The check tests failed. It has no page.\nstart\n##[error]it broke',
    );
  });

  it('a long log is shown from its end', () => {
    const shownOf = (log: string) => failedLog([{ check: aCheck('tests', 'failed'), log }]).split('\n')[1];
    expect(shownOf(`b${'😀'.repeat(9999)}`)).toBe(`b${'😀'.repeat(9999)}`);
    expect(shownOf(`b${'😀'.repeat(10_000)}`)).toBe(`…${'😀'.repeat(10_000)}`);
  });
});
