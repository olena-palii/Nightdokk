import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NodeUnavailableError } from '../core/errors.ts';
import { type Outlasts, SessionTurns, type Turn } from './sessionTurns.ts';

const A = 'a';
const MINUTE = 60_000;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function held(turns: SessionTurns, turn: Turn): { free: () => void; over: Promise<unknown> } {
  const gate = Promise.withResolvers<undefined>();
  const over = turns.turn(A, { turn, outlasts: 'nothing' }, () => gate.promise);
  return { free: () => gate.resolve(undefined), over };
}

it('turns are first come, first served, and each session has its own', async () => {
  const turns = new SessionTurns();
  const order: string[] = [];
  const first = held(turns, 'change');
  const others = ['second', 'third'].map((name) => turns.turn(A, { turn: 'end', outlasts: 'anything' }, () => order.push(name)));
  await turns.turn('b', { turn: 'change', outlasts: 'nothing' }, () => order.push('another session'));
  first.free();
  await Promise.all(others);
  expect(order).toEqual(['another session', 'second', 'third']);
});

it('a turn that is taken is not free, also in the step in which it is taken', async () => {
  const turns = new SessionTurns();
  const first = held(turns, 'change');
  expect(await turns.turnIfFree(A, (isFree) => isFree)).toBe(false);
  first.free();
  await first.over;
  expect(await turns.turnIfFree(A, (isFree) => isFree)).toBe(true);
});

it('a turn is free again after its work failed', async () => {
  const turns = new SessionTurns();
  const fail = () => Promise.reject(new Error('broken'));
  await expect(turns.turnIfFree(A, fail)).rejects.toThrow('broken');
  await expect(turns.turnOfAStop(A, fail)).rejects.toThrow('broken');
  await expect(turns.turnOfAReport(A, fail)).rejects.toThrow('broken');
  await expect(turns.turnOfACancel(A, fail)).rejects.toThrow('broken');
  expect(await turns.turnOfAStop(A, (isFree) => isFree)).toBe(true);
});

const WAITS: [Outlasts, Turn, boolean][] = [
  ['nothing', 'change', false],
  ['nothing', 'end', false],
  ['an_end', 'change', false],
  ['an_end', 'end', true],
  ['anything', 'change', true],
  ['anything', 'end', true],
];

it.each(WAITS)('one that outlasts %s waits longer than a minute for a turn to %s: %s', async (outlasts, turn, waits) => {
  const turns = new SessionTurns();
  const first = held(turns, turn);
  const answer = turns.turn(A, { turn: 'change', outlasts }, () => 'mine').catch((error: unknown) => error);
  let isSettled = false;
  void answer.then(() => (isSettled = true));
  await vi.advanceTimersByTimeAsync(MINUTE - 1);
  expect(isSettled).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(isSettled).toBe(!waits);
  await vi.advanceTimersByTimeAsync(5 * MINUTE);
  first.free();
  await first.over;
  if (waits) expect(await answer).toBe('mine');
  else expect(await answer).toBeInstanceOf(NodeUnavailableError);
  expect(vi.getTimerCount()).toBe(0);
  expect(await turns.turnIfFree(A, (isFree) => isFree)).toBe(true);
});

it('a turn that was waited for may itself take longer than a minute', async () => {
  const turns = new SessionTurns();
  const first = held(turns, 'change');
  const gate = Promise.withResolvers<string>();
  const second = turns.turn(A, { turn: 'change', outlasts: 'nothing' }, () => gate.promise);
  first.free();
  await first.over;
  await vi.advanceTimersByTimeAsync(3 * MINUTE);
  gate.resolve('done');
  expect(await second).toBe('done');
});

it('a cancel lets all others that wait give up at once, and nobody gets a turn until it is over', async () => {
  const turns = new SessionTurns();
  const first = held(turns, 'change');
  const isFree = (free: boolean): boolean => free;
  const waiting = [
    turns.turn(A, { turn: 'change', outlasts: 'nothing' }, isFree),
    turns.turnOfAStop(A, isFree),
    turns.turnOfAReport(A, isFree),
  ];
  const other = turns.turn('b', { turn: 'change', outlasts: 'nothing' }, isFree);
  const carriedOut = turns.turnOfACancel(A, () => 'cancelled');
  turns.askToCancel(A);
  expect(await Promise.all([...waiting, other])).toEqual([false, false, false, true]);
  first.free();
  expect(await carriedOut).toBe('cancelled');
  const late = [turns.turnIfFree(A, isFree), turns.turnOfAStop(A, isFree), turns.turnOfAReport(A, isFree)];
  expect(await Promise.all(late)).toEqual([false, false, false]);
  turns.cancelIsOver(A);
  expect(await turns.turnIfFree(A, isFree)).toBe(true);
});

it('a stop lets every report pass that waits, also one that comes while it waits itself', async () => {
  const turns = new SessionTurns();
  const order: string[] = [];
  const first = held(turns, 'end');
  const stop = turns.turnOfAStop(A, () => order.push('stop'));
  const reports = ['report', 'late report'].map((name) => turns.turnOfAReport(A, () => order.push(name)));
  const elsewhere = turns.turnOfAReport('b', () => new Promise(() => undefined));
  first.free();
  await Promise.all([stop, ...reports]);
  expect(order).toEqual(['report', 'late report', 'stop']);
  void elsewhere;
});

function reportThatWorksOnAfterACancel(turns: SessionTurns, ended = (): void => undefined): { free: () => void; over: Promise<unknown> } {
  const gate = Promise.withResolvers<undefined>();
  turns.askToCancel(A);
  const over = turns.turnOfAReport(A, () => gate.promise.then(ended));
  turns.cancelIsOver(A);
  return { free: () => gate.resolve(undefined), over };
}

it('a stop sleeps until a report without a turn has ended', async () => {
  const turns = new SessionTurns();
  const order: string[] = [];
  const report = reportThatWorksOnAfterACancel(turns, () => void order.push('report'));
  const stop = turns.turnOfAStop(A, () => order.push('stop'));
  await vi.advanceTimersByTimeAsync(1000);
  expect(order).toEqual([]);
  expect(await turns.turnIfFree(A, (isFree) => isFree)).toBe(true);
  report.free();
  await stop;
  expect(order).toEqual(['report', 'stop']);
  expect(vi.getTimerCount()).toBe(0);
});

it('a stop that sleeps until a report has ended still gives up for a cancel and after a minute', async () => {
  const turns = new SessionTurns();
  const report = reportThatWorksOnAfterACancel(turns);
  const cancelled = turns.turnOfAStop(A, (isFree) => isFree);
  await vi.advanceTimersByTimeAsync(1);
  turns.askToCancel(A);
  expect(await cancelled).toBe(false);
  turns.cancelIsOver(A);
  const late = expect(turns.turnOfAStop(A, (isFree) => isFree)).rejects.toThrow(NodeUnavailableError);
  await vi.advanceTimersByTimeAsync(MINUTE);
  await late;
  report.free();
  await report.over;
  expect(await turns.turnOfAStop(A, (isFree) => isFree)).toBe(true);
});

it('a stop that has slept for one report sleeps again for the next', async () => {
  const turns = new SessionTurns();
  const order: string[] = [];
  const first = reportThatWorksOnAfterACancel(turns, () => void order.push('first report'));
  const stop = turns.turnOfAStop(A, () => order.push('stop'));
  await vi.advanceTimersByTimeAsync(1);
  const holder = held(turns, 'end');
  first.free();
  await vi.advanceTimersByTimeAsync(1);
  const second = turns.turnOfAReport(A, () => order.push('second report'));
  holder.free();
  await Promise.all([stop, second]);
  expect(order).toEqual(['first report', 'second report', 'stop']);
});

it.each([
  ['change', false],
  ['end', true],
] as const)('a stop that sleeps for a report outlasts a turn to %s: %s', async (turn, waits) => {
  const turns = new SessionTurns();
  const report = reportThatWorksOnAfterACancel(turns);
  const stop = turns.turnOfAStop(A, () => 'stopped').catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(1);
  const holder = held(turns, turn);
  await vi.advanceTimersByTimeAsync(MINUTE);
  holder.free();
  report.free();
  await Promise.all([holder.over, report.over]);
  if (waits) expect(await stop).toBe('stopped');
  else expect(await stop).toBeInstanceOf(NodeUnavailableError);
});
