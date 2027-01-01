import { expect, it } from 'vitest';
import { Lock, LockOrderError, Locks, inNewContext } from './lock.ts';

const nothing = (): undefined => undefined;

it('a free lock is taken before the caller goes on', async () => {
  const lock = new Lock('session');
  const first = lock.hold(nothing);
  expect(lock.isHeld).toBe(true);
  expect(lock.holdIfFree(nothing)).toBeNull();
  await first;
  expect(await lock.holdIfFree(() => 'mine')).toBe('mine');
});

it('a newcomer does not get the lock before the one that waits', async () => {
  const lock = new Lock('session');
  const order: string[] = [];
  const first = lock.hold(() => order.push('first'));
  const gate = Promise.withResolvers<undefined>();
  const second = lock.hold(async () => {
    order.push('second');
    await gate.promise;
  });
  await first;
  expect(lock.holdIfFree(() => order.push('newcomer'))).toBeNull();
  gate.resolve(undefined);
  await second;
  expect(order).toEqual(['first', 'second']);
});

it('a log turn is taken inside a session turn, never the other way round', async () => {
  const sessions = new Locks('session');
  const logs = new Locks('log');
  expect(await sessions.hold('a', () => logs.hold('a', () => 'saved'))).toBe('saved');
  await expect(logs.hold('a', () => sessions.hold('a', nothing))).rejects.toThrow('Work that holds a log lock cannot take a session lock');
  await expect(logs.hold('a', async () => await sessions.holdIfFree('a', nothing))).rejects.toThrow(LockOrderError);
});

it('two turns of one kind, or the same lock twice, fail at once instead of waiting for ever', async () => {
  const sessions = new Locks('session');
  const lock = new Lock('other');
  await expect(sessions.hold('a', () => sessions.hold('b', nothing))).rejects.toThrow(LockOrderError);
  await expect(lock.hold(() => lock.hold(nothing))).rejects.toThrow('This work holds the other lock already');
  await expect(sessions.hold('a', async () => await sessions.holdIfFree('a', nothing))).rejects.toThrow(LockOrderError);
  expect(sessions.isHeld('a')).toBe(false);
});

it('work that outlives its lock, or starts in a new context, may take one again', async () => {
  const lock = new Lock('session');
  const over = Promise.withResolvers<undefined>();
  let later = Promise.resolve('');
  let apart = Promise.resolve('');
  await lock.hold(() => {
    later = over.promise.then(() => lock.hold(() => 'later'));
    apart = inNewContext(() => lock.hold(() => 'apart'));
  });
  over.resolve(undefined);
  expect(await Promise.all([later, apart])).toEqual(['later', 'apart']);
});

it('who has given up does not take the lock, and who holds it is not disturbed', async () => {
  const lock = new Lock('session');
  const gaveUp = AbortSignal.abort(new Error('given up'));
  await expect(lock.hold(nothing, { signal: gaveUp })).rejects.toThrow('given up');
  expect(lock.isHeld).toBe(false);
  const leaving = new AbortController();
  const work = lock.hold(async () => {
    leaving.abort(new Error('too late'));
    return Promise.resolve('done');
  }, leaving);
  expect(await work).toBe('done');
});

it('a key stays taken while somebody who waited for it works', async () => {
  const locks = new Locks('session');
  const gate = Promise.withResolvers<undefined>();
  const first = locks.hold('a', nothing);
  const second = locks.hold('a', () => gate.promise);
  await first;
  expect(locks.isHeld('a')).toBe(true);
  expect(locks.holdIfFree('a', nothing)).toBeNull();
  gate.resolve(undefined);
  await second;
  expect(locks.isHeld('a')).toBe(false);
});

it('the same lock twice fails also with another lock in between', async () => {
  const sessions = new Locks('session');
  const other = new Lock('other');
  const twice = sessions.hold('a', () => other.hold(() => sessions.hold('a', nothing)));
  await expect(twice).rejects.toThrow('This work holds the session lock already');
});

it.each([0, 1, 2, 3, 4, 5, 6, 7, 8])('who gives up %i steps after the holder ends never works with an aborted signal', async (steps) => {
  const lock = new Lock('session');
  const gate = Promise.withResolvers<undefined>();
  const leaving = new AbortController();
  const startedAborted: boolean[] = [];
  const first = lock.hold(() => gate.promise);
  const second = lock.hold(() => startedAborted.push(leaving.signal.aborted), leaving);
  const third = lock.hold(() => 'third');
  const released = gate.promise.then(async () => {
    for (let step = 0; step < steps; step += 1) await Promise.resolve();
    leaving.abort(new Error('given up'));
  });
  gate.resolve(undefined);
  await Promise.allSettled([first, released, second]);
  expect(startedAborted).not.toContain(true);
  expect(await third).toBe('third');
  expect(lock.isHeld).toBe(false);
});
