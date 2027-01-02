import { expect, it } from 'vitest';
import { HOUR, MINUTE, SECOND } from '../test/limitWorld.ts';
import { LineWorld } from '../test/lineWorld.ts';
import { OTHER, repeated } from '../test/runWorld.ts';

const WAITING = [...repeated('paused_limit', 3), ...repeated('queued', 3)];
const TRY_FIRST = 'After a sign-in to codex, one run tries it before the others start';

class SignedOut extends LineWorld {
  #single = 20;

  async signOut(...runIds: readonly string[]): Promise<void> {
    await this.printAll(runIds, 'id', 'signed out');
  }

  signIn(mark: string): void {
    this.marks.set('codex', mark);
  }

  async singlePrints(...lines: string[]): Promise<void> {
    this.#single += 1;
    await this.reads(await this.start(this.another(this.#single)), ...lines);
  }

  get every(): string[] {
    return this.statesOf([...this.working, ...this.queued]);
  }
}

const aLine = (): Promise<SignedOut> => new SignedOut().open(3);

async function signedOut(): Promise<SignedOut> {
  const line = await aLine();
  await line.signOut(...line.working);
  return line;
}

async function trying(): Promise<{ line: SignedOut; tried: string }> {
  const line = await signedOut();
  line.signIn('new');
  await line.after(SECOND);
  const [tried = '', ...others] = line.running;
  expect(others).toEqual([]);
  expect(line.working).toContain(tried);
  return { line, tried };
}

it('signed out work waits for a sign in however long it takes', async () => {
  const line = await signedOut();
  await line.after(SECOND);
  await line.after(72 * HOUR);
  expect(line.every).toEqual(WAITING);
  expect(line.shown(line.working[0] ?? '').reason).toEqual({ kind: 'signed_out', provider: 'codex' });
  expect(line.holds).toEqual([['signed_out', 'codex', null]]);
  expect(line.messages).toEqual(['Signed out of codex. Sign in: npm run auth:codex']);
});

it.each(['mark', 'try again'])('after a sign in one paused run tries first and then everything goes on: %s', async (way) => {
  const line = await signedOut();
  await line.after(SECOND);
  if (way === 'mark') line.signIn('new');
  else line.signIns.tryAgain('codex');
  await line.after(SECOND);
  await line.after(2 * HOUR);
  const [tried = ''] = line.running;
  expect(line.running).toEqual([tried]);
  expect(line.working).toContain(tried);
  expect(line.messages).toEqual([TRY_FIRST]);
  await line.print(tried, 'done');
  await line.after(SECOND);
  expect(line.statesOf(line.working.filter((id) => id !== tried))).toEqual(['running', 'running']);
  expect(line.holds).toEqual([]);
});

it('a try that is signed out again makes everything wait for the next sign in', async () => {
  const { line, tried } = await trying();
  await line.signOut(tried);
  await line.after(HOUR);
  expect(line.every).toEqual(WAITING);
  line.signIn('second');
  await line.after(SECOND);
  expect(line.running).toHaveLength(1);
});

it.each(['broken', 'cancel'])('the next work tries when a try ends without showing anything: %s', async (ending) => {
  const { line, tried } = await trying();
  if (ending === 'broken') await line.print(tried, 'broken');
  else {
    line.inner.service.cancel(line.step(tried).id);
    await line.carryOut();
  }
  await line.after(SECOND);
  expect(line.running).toHaveLength(1);
  expect(line.running).not.toEqual([tried]);
});

it('a queued run tries when no session waits and the others wait for it', async () => {
  const line = await aLine();
  const [first = '', ...others] = line.working;
  await line.print(first, 'signed out');
  await line.printAll(others, 'broken');
  await line.after(SECOND);
  expect(line.statesOf(line.queued)).toEqual(repeated('queued', 3));
  line.signIn('new');
  await line.after(SECOND);
  await line.after(SECOND);
  expect(line.statesOf(line.queued)).toEqual(['running', 'queued', 'queued']);
});

it('a try that pauses goes on by itself and the others still wait', async () => {
  const { line, tried } = await trying();
  await line.print(tried, 'id', 'flaky');
  await line.after(SECOND);
  expect(line.running).toEqual([]);
  await line.after(MINUTE);
  await line.after(SECOND);
  expect(line.running).toEqual([tried]);
});

it('a try that works is over even when a newer agent was signed out', async () => {
  const { line, tried } = await trying();
  await line.singlePrints('signed out');
  await line.print(tried, 'id', 'wait');
  line.signIn('newer');
  await line.after(SECOND);
  expect(line.running.filter((id) => id !== tried)).toHaveLength(1);
});

it('a silent try blocks no later try once another agent has worked', async () => {
  const { line, tried } = await trying();
  await line.singlePrints('done');
  await line.after(SECOND);
  await line.signOut(...line.running.filter((id) => id !== tried));
  await line.after(SECOND);
  expect(line.running).toEqual([tried]);
  line.signIn('newer');
  await line.after(SECOND);
  expect(line.running).toHaveLength(2);
});

it('a try is remembered after a restart', async () => {
  const { line, tried } = await trying();
  line.build();
  await line.after(SECOND);
  expect(line.running).toEqual([tried]);
});

it('an agent that works anyway lets everything go on', async () => {
  const line = await aLine();
  const [late = '', ...others] = line.working;
  await line.signOut(...others);
  line.inner.reading.records.signIns.noteStart(line.step(late).id, 'codex');
  await line.after(SECOND);
  expect(line.running).toEqual([late]);
  await line.print(late, 'done');
  await line.after(SECOND);
  expect(line.statesOf(others)).toEqual(['running', 'running']);
});

it('another provider goes on', async () => {
  const line = await signedOut();
  await line.cancelRuns(...line.queued);
  const [held, other] = [await line.add(), await line.add(OTHER)];
  await line.after(SECOND);
  expect(line.statesOf([held, other])).toEqual(['queued', 'running']);
});

it('a new run of a signed out provider waits at once', async () => {
  const line = await aLine();
  await line.cancelRuns(...line.queued);
  await line.print(line.working[0] ?? '', 'signed out');
  await line.after(SECOND);
  expect(line.statesOf([await line.add()])).toEqual(['queued']);
});

it('a session paused for another reason waits for the sign in too', async () => {
  const line = await aLine();
  const [flaky = '', refused = ''] = line.working;
  await line.print(flaky, 'id', 'flaky');
  await line.signOut(refused);
  await line.after(5 * MINUTE);
  expect(line.step(flaky)).toMatchObject({ state: 'paused_limit', recovery: { problem: { kind: 'signed_out' } } });
});

it('a lost first session waits in the queue and takes no place', async () => {
  const line = await signedOut();
  await line.after(SECOND);
  const others = await line.addMany(3, OTHER);
  const [lost = ''] = line.queued;
  line.runs.updateRun({ ...line.runs.getRun(lost), state: 'running' });
  await line.after(SECOND);
  expect(line.runs.stepSessions(lost)).toEqual([]);
  expect(line.statesOf([lost])).toEqual(['queued']);
  expect(line.statesOf(others)).not.toContain('queued');
});

it('a queued run leaves the try to a paused one that cannot continue yet', async () => {
  const line = await signedOut();
  await line.after(SECOND);
  line.signIns.tryAgain('codex');
  await line.tickQueue();
  expect(line.running).toEqual([]);
  await line.after(SECOND);
  expect(line.running).toHaveLength(1);
  expect(line.working).toEqual(expect.arrayContaining(line.running));
});

it('a signed out queue asks the computer once for all its runs', async () => {
  const line = await signedOut();
  await line.after(SECOND);
  line.asked.length = 0;
  await line.tickQueue();
  expect(line.asked.filter((question) => question === 'hasImage')).toHaveLength(1);
});

it('the sign out is shown next to a problem of the computer', async () => {
  const line = await signedOut();
  line.isDiskFull = true;
  await line.after(SECOND);
  expect(line.holds).toEqual([
    ['disk_full', null, null],
    ['signed_out', 'codex', null],
  ]);
  line.isDiskFull = false;
  await line.after(SECOND);
  expect(line.holds).toEqual([['signed_out', 'codex', null]]);
});

it('the sign out is shown while paused runs wait to continue after a usage limit', async () => {
  const line = await aLine();
  await line.printAll(line.working, 'id', 'quota');
  await line.after(2 * HOUR);
  expect(line.running).toHaveLength(3);
  await line.signOut(...line.running);
  await line.after(2 * HOUR);
  expect(line.holds).toContainEqual(['signed_out', 'codex', null]);
  expect(line.running).toEqual([]);
});

it('a sign in shown during a pass lets no newer run go before an older one', async () => {
  const { line, tried } = await trying();
  let places = 0;
  line.during = async (question) => {
    if (question !== 'folderOf') return;
    places += 1;
    if (places === 2) await line.print(tried, 'done');
  };
  await line.tickQueue();
  expect(places).toBe(3);
  expect(line.statesOf(line.queued)).toEqual(repeated('queued', 3));
  await line.after(SECOND);
  expect(line.statesOf(line.queued)[0]).toBe('running');
});

it('a session that pauses during a pass still tries before a queued run', async () => {
  const line = await aLine();
  await line.cancelRuns(...line.queued);
  const [last = '', ...others] = line.working;
  await line.add(OTHER);
  const queued = await line.add();
  let looks = 0;
  line.during = async (question) => {
    if (question !== 'hasImage') return;
    looks += 1;
    if (looks !== 2) return;
    await line.signOut(last);
    line.signIns.tryAgain('codex');
  };
  await line.cancelRuns(...others);
  await line.tickQueue();
  expect(looks).toBeGreaterThanOrEqual(2);
  expect(line.statesOf([queued])).toEqual(['queued']);
  await line.after(SECOND);
  expect(line.statesOf([last, queued])).toEqual(['running', 'queued']);
});

it('a session that pauses right before the lock still tries before a queued run', async () => {
  const line = await aLine();
  const [last = '', ...others] = line.working;
  await line.signOut(...others);
  await line.cancelRuns(...others);
  line.signIns.tryAgain('codex');
  const waiting = [last];
  line.during = async (question) => {
    if (question !== 'hasImage') return;
    line.pass(SECOND);
    await line.signOut(...waiting.splice(0));
  };
  await line.tickQueue();
  expect(waiting).toEqual([]);
  expect(line.statesOf(line.queued)).toEqual(repeated('queued', 3));
  await line.after(SECOND);
  expect(line.running).toEqual([last]);
});

it('the queue says that a try comes first and not that it runs', async () => {
  const line = await signedOut();
  line.isImageMissing = true;
  line.signIns.tryAgain('codex');
  await line.tickQueue();
  expect(line.messages).toContain(TRY_FIRST);
  expect(line.holds.map(([kind]) => kind)).toEqual(['image_missing', 'signed_out']);
});
