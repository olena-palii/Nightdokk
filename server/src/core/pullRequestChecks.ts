import { linesOf } from './lines.ts';
import { change, create } from './model.ts';
import { type CheckOutcome, type CheckResult, Judgement, type PullRequestReading, type Verdict } from './pullRequests.ts';
import { millisecondsBetween, type Time } from './time.ts';

const MINUTE = 60_000;
const NO_CHECKS_AFTER = 15 * MINUTE;
const SILENT_AFTER = 120 * MINUTE;
const OTHER_HEAD_AFTER = 5 * MINUTE;
const LOG_CHARS = 10_000;
const PIECE_CHARS = 64 * 1024;
const ERROR = '##[error]';

const distinct = (names: Iterable<string>): string[] => [...new Set(names)].sort();

export const checksWith = ({ checks }: PullRequestReading, outcome: CheckOutcome): string[] =>
  distinct(checks.filter((check) => check.outcome === outcome).map(({ name }) => name));

function unfinishedChecks(reading: PullRequestReading): string[] {
  const reported = new Set(reading.checks.filter(({ may_be_required }) => may_be_required).map(({ name }) => name));
  return distinct([...checksWith(reading, 'pending'), ...reading.required.filter((name) => !reported.has(name))]);
}

const judged = (verdict: Verdict, checks: string[] = []): Judgement => create(Judgement, { verdict, checks });

function whileUnfinished(reading: PullRequestReading, waited: number): Judgement {
  if (reading.checks.length === 0 && reading.all_listed && waited >= NO_CHECKS_AFTER) return judged('no_checks');
  if (waited < SILENT_AFTER) return judged('waiting', unfinishedChecks(reading));
  const failed = checksWith(reading, 'failed');
  return failed.length > 0 ? judged('failed', failed) : judged('silent', unfinishedChecks(reading));
}

function judgeFinished(reading: PullRequestReading): Judgement {
  const failed = checksWith(reading, 'failed');
  if (failed.length > 0) return judged('failed', failed);
  const broken = checksWith(reading, 'broken');
  return broken.length > 0 ? judged('broken', broken) : judged('passed');
}

function judgeOpen(reading: PullRequestReading, waited: number): Judgement {
  const isUnfinished = reading.checks.length === 0 || !reading.all_listed || unfinishedChecks(reading).length > 0;
  const hasFailed = checksWith(reading, 'failed').length > 0;
  if (reading.has_conflict === true && (isUnfinished || !hasFailed)) return judged('conflict');
  return isUnfinished || reading.has_conflict === null ? whileUnfinished(reading, waited) : judgeFinished(reading);
}

function verdictOn(reading: PullRequestReading, commit: string, waited: number): Judgement {
  if (reading.state !== 'open') return judged(reading.state);
  if (reading.head !== commit) return judged(waited >= OTHER_HEAD_AFTER ? 'other_head' : 'waiting');
  return judgeOpen(reading, waited);
}

export function judge(reading: PullRequestReading, commit: string, waited: number): Judgement {
  const judgement = verdictOn(reading, commit, waited);
  if (reading.head !== commit) return judgement;
  return change(Judgement, judgement, {
    passed: checksWith(reading, 'passed').length,
    total: new Set([...reading.checks.map(({ name }) => name), ...reading.required]).size,
    conflict: reading.has_conflict === true,
  });
}

const withoutTimes = (log: string): string => log.replace(/(?<![^\n])\ufeff?\d{4}-\d\d-\d\dT[\d:.]+Z ?/g, '');

function withoutColors(log: string): string {
  const [first = '', ...parts] = log.split('\x1b');
  const rest = parts.map((part) => (/^\[[0-9;]*[A-Za-z]/.test(part) ? part.replace(/^\[[0-9;]*[A-Za-z]/, '') : `\x1b${part}`));
  return [first, ...rest].join('');
}

const cleanLines = (log: string): string[] => linesOf(withoutColors(withoutTimes(log)));
const isError = (line: string): boolean => line.startsWith(ERROR);

function endOfErrorBefore(log: string, end: number, size: number): number {
  let upTo = end;
  while (upTo > 0) {
    const start = upTo <= size ? 0 : log.lastIndexOf('\n', upTo - size - 1) + 1;
    if (cleanLines(log.slice(start, upTo)).some(isError)) return upTo;
    upTo = start;
  }
  return -1;
}

const endOfLastError = (log: string): number => endOfErrorBefore(log, endOfErrorBefore(log, log.length, PIECE_CHARS), 1);

const startOfEnd = (log: string, size: number): number => (size >= log.length ? 0 : log.lastIndexOf('\n', log.length - size) + 1);

function upToLastError(log: string): string {
  const lines = cleanLines(log);
  const lastError = lines.findLastIndex(isError);
  return (lastError === -1 ? lines : lines.slice(0, lastError + 1)).join('\n');
}

function cutTo(text: string, limit: number): string | null {
  const characters = Array.from(text.slice(-2 * (limit + 1)));
  return characters.length <= limit ? null : `…${characters.slice(characters.length - limit).join('')}`;
}

function failedPart(log: string, limit: number): string {
  const end = endOfLastError(log);
  const shown = end === -1 ? log : log.slice(0, end);
  for (let size = 4 * limit + 1; ; size *= 2) {
    const start = startOfEnd(shown, size);
    const text = upToLastError(shown.slice(start));
    const cut = cutTo(text, limit);
    if (cut !== null) return cut;
    if (start === 0) return text;
  }
}

export interface FailedCheck {
  readonly check: CheckResult;
  readonly log: string;
}

export function failedLog(failed: readonly FailedCheck[]): string {
  const limit = Math.floor(LOG_CHARS / Math.max(failed.length, 1));
  return failed
    .map(({ check, log }) => {
      const page = check.url || 'It has no page.';
      return `The check ${check.name} failed. ${page}\n${failedPart(log, limit) || 'Its log is not available.'}`;
    })
    .join('\n\n');
}

const isLate = (verdict: Verdict): boolean => verdict === 'other_head' || verdict === 'no_checks' || verdict === 'silent';

export interface CheckWait {
  readonly commit: string;
  readonly since: Time;
  readonly judgement: Judgement | null;
}

export function judgeWait(reading: PullRequestReading, wait: CheckWait, now: Time): { judgement: Judgement; since: Time } {
  const judgement = judge(reading, wait.commit, millisecondsBetween(wait.since, now));
  const before = wait.judgement?.verdict ?? 'waiting';
  const isStillLate = isLate(before) && before === judgement.verdict;
  const hasFailedLate = before === 'silent' && judgement.verdict === 'failed';
  if (before === 'waiting' || isStillLate || hasFailedLate) return { judgement, since: wait.since };
  return { judgement: judge(reading, wait.commit, 0), since: now };
}
