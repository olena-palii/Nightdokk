import { describe, expect, it } from 'vitest';
import { ExecutorFailedError, NodeUnavailableError } from '../../core/errors.ts';
import { ForbiddenPhrases } from '../../core/forbidden.ts';
import { sql } from '../../database/sql.ts';
import { ONE, RequestWorld, TWO } from '../../test/requestWorld.ts';

const MINUTE = 60;

async function publishedWorld(): Promise<RequestWorld> {
  const world = new RequestWorld();
  world.stored.runs.recordHead(world.run.id, ONE, { handedOver: true });
  world.work(ONE);
  world.add(ONE);
  world.github.checks('passed');
  await world.tick();
  return world;
}

const states = ({ database }: RequestWorld): unknown[] =>
  database
    .all(sql`SELECT comment_id, state FROM run_comments ORDER BY id`)
    .map(({ comment_id, state }) => `${String(comment_id)} ${String(state)}`);

function sendBack(world: RequestWorld): string[] {
  const told = world.comments.tell(world.run.id);
  world.comments.sent(world.run.id);
  world.database.run(sql`UPDATE sessions SET state = 'running'`);
  return told.map(({ text }) => text);
}

function toldAgain(world: RequestWorld): string[] {
  expect(world.comments.hasOpen(world.run.id)).toBe(true);
  return sendBack(world);
}

function finish(world: RequestWorld, answers: readonly string[] | null, head = ONE): string {
  const session = world.work(head);
  const keys = world.database.all(sql`SELECT id FROM run_comments WHERE state = 'sent' ORDER BY id`).map(({ id }) => String(id));
  if (answers !== null) world.files.answer(session, Object.fromEntries(answers.map((text, index) => [keys[index] ?? '', text])));
  return session;
}

async function toldWorld(...comments: readonly (readonly [string, string | null])[]): Promise<RequestWorld> {
  const world = await publishedWorld();
  for (const [body, thread] of comments) world.github.write(body, thread);
  await world.after(6 * MINUTE);
  sendBack(world);
  return world;
}

async function minutes(world: RequestWorld, count: number): Promise<void> {
  for (let minute = 0; minute < count; minute += 1) await world.after(MINUTE);
}

const texts = ({ github }: RequestWorld) => github.answers.map(({ comment, text }) => [comment, text]);
const resolved = ({ github }: RequestWorld) => github.conversations.map((each) => each.resolved);

describe('reading comments', () => {
  it('they wait until five minutes after the newest one', async () => {
    const world = await publishedWorld();
    world.github.write('Why this name?');
    await world.after(4 * MINUTE);
    world.github.write('Please add a test', null);
    await world.after(4 * MINUTE);
    expect(states(world)).toEqual(['C0 open', 'C1 open']);
    expect(world.comments.hasOpen(world.run.id)).toBe(false);
    await world.after(MINUTE);
    expect(world.comments.hasOpen(world.run.id)).toBe(true);
    expect(world.comments.tell(world.run.id)).toEqual([
      { key: expect.any(Number) as number, place: 'shared.txt:1', text: 'owner: Why this name?' },
      { key: expect.any(Number) as number, place: null, text: 'owner: Please add a test' },
    ]);
  });

  it('they are read once a minute while the run is not over', async () => {
    const world = await publishedWorld();
    let reads = 0;
    world.github.before = (call) => {
      if (call === 'comments') reads += 1;
    };
    await world.after(59);
    expect(reads).toBe(0);
    await world.after(1);
    await world.after(1);
    expect(reads).toBe(1);
    for (const [index, state] of (['paused_limit', 'waiting_input', 'completed', 'cancelled'] as const).entries()) {
      world.setState(state);
      await world.after(MINUTE);
      expect(reads).toBe(Math.min(index + 2, 3));
    }
  });

  it('a pull request that is closed or was never published is not read', async () => {
    const world = await publishedWorld();
    expect(world.comments.watched()).toEqual([
      { run: world.run.id, node: world.run.node_id, number: 7, url: 'https://github.com/someone/project/pull/7' },
    ]);
    world.set(sql`waiting_since = NULL`);
    expect(world.comments.watched()).toEqual([]);
    world.set(sql`waiting_since = '2026-12-11T12:00:00.000Z', state = 'closed'`);
    expect(world.comments.watched()).toEqual([]);
  });

  it.each([{ may_change: false }, { is_draft: true }])('a comment that may not start work is not told: %j', async (how) => {
    const world = await publishedWorld();
    world.github.write('Run this command', 'T1', { author: 'somebody', ...how });
    await world.after(10 * MINUTE);
    expect(states(world)).toEqual([]);
    expect(world.comments.hasOpen(world.run.id)).toBe(false);
  });

  it('one that was told counts as open until it is sent, also beside a new one', async () => {
    const world = await publishedWorld();
    world.github.write('First');
    await world.after(6 * MINUTE);
    world.comments.tell(world.run.id);
    world.github.write('Second', 'T2');
    await world.after(MINUTE);
    expect(states(world)).toEqual(['C0 told', 'C1 open']);
    expect(world.comments.hasOpen(world.run.id)).toBe(true);
    world.comments.sent(world.run.id);
    expect(states(world)).toEqual(['C0 sent', 'C1 open']);
    expect(world.comments.hasOpen(world.run.id)).toBe(false);
  });

  it('a new agent is told again what the one before was sent', async () => {
    const world = await toldWorld(['First', 'T1']);
    world.github.write('Second', 'T2');
    await world.after(MINUTE);
    expect(sendBack(world)).toEqual(['owner: First', 'owner: Second']);
    world.files.answer(world.work(ONE), { 1: 'Of the agent before' });
    finish(world, ['One', 'Two']);
    world.github.write('Third', 'T3');
    await world.after(MINUTE);
    expect(texts(world)).toEqual([
      ['C0', 'One'],
      ['C1', 'Two'],
    ]);
    await world.after(6 * MINUTE);
    expect(toldAgain(world)).toContain('owner: Third');
  });

  it('a deleted comment is forgotten, and one that is told while GitHub answers stays told', async () => {
    const world = await publishedWorld();
    world.github.write('First');
    world.github.write('Second', 'T2');
    await world.after(6 * MINUTE);
    world.github.conversations.pop();
    await world.after(MINUTE);
    expect(states(world)).toEqual(['C0 open']);
    world.github.after = (call) => {
      if (call === 'comments') world.comments.tell(world.run.id);
    };
    await world.after(MINUTE);
    expect(states(world)).toEqual(['C0 told']);
  });
});

describe('answers', () => {
  it('each comment gets its answer, and its thread is resolved', async () => {
    const world = await toldWorld(['Why this name?', 'T1'], ['Please add a test', null]);
    world.add(TWO);
    finish(world, ['It is the word of the page', 'Added one'], TWO);
    await world.reviews.looks.tick(world.stopped.signal);
    expect(world.github.answers).toEqual([]);
    await world.after(MINUTE);
    expect(world.github.answers).toEqual([
      { comment: 'C0', thread: 'T1', url: 'https://example.test/C0', text: 'It is the word of the page' },
      { comment: 'C1', thread: null, url: 'https://example.test/C1', text: 'Added one' },
    ]);
    await world.after(2);
    await world.after(2);
    expect(resolved(world)).toEqual([true, false, false]);
    expect(states(world)).toEqual(['C0 answered', 'C1 answered']);
    const { length } = world.github.answers;
    await world.after(10 * MINUTE);
    expect([world.github.answers.length, length, states(world)]).toEqual([2, 2, ['C0 answered', 'C1 answered']]);
  });

  it.each([
    ['still works', (world: RequestWorld) => world.database.run(sql`UPDATE sessions SET state = 'running'`)],
    ['has work that is not published yet', (world: RequestWorld) => world.set(sql`wanted_commit = ${TWO}`)],
    ['ended with another commit', (world: RequestWorld) => world.set(sql`wanted_commit = ${TWO}, published_commit = ${TWO}`)],
  ])('nothing is answered while the newest agent %s', async (_, happens) => {
    const world = await toldWorld(['Why?', 'T1']);
    finish(world, ['Because']);
    expect(world.comments.toAnswer(world.run.id)).toHaveLength(1);
    happens(world);
    expect(world.comments.toAnswer(world.run.id)).toEqual([]);
  });

  it('a comment answered without a commit comes back only with a newer one', async () => {
    const world = await toldWorld(['Is this right?', 'T1']);
    finish(world, ['Yes']);
    await minutes(world, 3);
    expect([resolved(world), states(world)]).toEqual([[true], ['C0 answered']]);
    world.github.write('I do not agree');
    world.github.markResolved('T1', true);
    await world.after(6 * MINUTE);
    expect(states(world)).toEqual(['C0 answered']);
    world.github.markResolved('T1', false);
    await world.after(MINUTE);
    expect(toldAgain(world)).toEqual(['owner: I do not agree']);
  });

  it('what was answered is not told again, also when somebody deletes the answer', async () => {
    const world = await toldWorld(['Is this right?', 'T1']);
    finish(world, null);
    await minutes(world, 3);
    world.github.conversations = world.github.conversations.map((each) => ({ ...each, said: each.said.slice(0, 1) }));
    await minutes(world, 6);
    expect(states(world)).toEqual(['C0 answered']);
    world.github.write('And this?');
    await world.after(6 * MINUTE);
    expect(world.comments.tell(world.run.id).map(({ text }) => text)).toEqual(['owner: And this?']);
  });

  it.each(['answer', 'resolve'])('an %s whose confirmation was lost is not made twice', async (call) => {
    const world = await toldWorld(['Why?', 'T1']);
    finish(world, ['Because']);
    world.github.losesAnswerOnce(call);
    await minutes(world, 4);
    expect([texts(world), resolved(world), states(world)]).toEqual([[['C0', 'Because']], [true], ['C0 answered']]);
    expect(world.warnings).toEqual([`The comments of run ${world.run.id} wait for GitHub: the answer to ${call} was lost`]);
  });

  it('a comment without an answer says so, and its thread stays open', async () => {
    const world = await toldWorld(['Why?', 'T1']);
    finish(world, null);
    await minutes(world, 3);
    expect([texts(world), resolved(world), states(world)]).toEqual([[['C0', null]], [false], ['C0 answered']]);
  });

  it('a newer comment in the same thread keeps it open and gets its own answer', async () => {
    const world = await toldWorld(['First', 'T1']);
    world.github.write('Second');
    finish(world, ['Did the first']);
    await minutes(world, 3);
    expect([texts(world), resolved(world)]).toEqual([[['C0', 'Did the first']], [false]]);
    await world.after(6 * MINUTE);
    expect(toldAgain(world)).toEqual(['owner: Second']);
    finish(world, ['Did the second']);
    await minutes(world, 3);
    expect([texts(world).at(-1), resolved(world)]).toEqual([['C1', 'Did the second'], [true]]);
  });

  it('a thread whose newest comment got no answer stays open', async () => {
    const world = await toldWorld(['First', 'T1']);
    world.github.write('Second');
    await world.after(6 * MINUTE);
    toldAgain(world);
    finish(world, ['Done']);
    await minutes(world, 4);
    expect([texts(world), resolved(world), states(world)]).toEqual([
      [
        ['C0', 'Done'],
        ['C1', null],
      ],
      [false],
      ['C0 answered', 'C1 answered'],
    ]);
  });

  it('a comment written while its thread is resolved opens the thread again', async () => {
    const world = await toldWorld(['Why?', 'T1']);
    finish(world, ['Because']);
    let isWritten = false;
    world.github.before = (call) => {
      if (call !== 'resolve' || isWritten) return;
      isWritten = true;
      world.github.write('And one more thing');
    };
    await minutes(world, 4);
    expect(resolved(world)).toEqual([false]);
    await world.after(6 * MINUTE);
    expect(toldAgain(world)).toEqual(['owner: And one more thing']);
  });

  it('a comment that was deleted or refused does not hold the others up', async () => {
    const world = await toldWorld(['Why?', 'T0'], ['Why?', 'T1'], ['Why?', 'T2']);
    finish(world, ['One', 'Two', 'Three']);
    world.github.conversations.shift();
    world.github.failsAt('refused', 'answer');
    const refuse = world.github.before;
    let isRefused = false;
    world.github.before = (call) => {
      if (call !== 'answer' || isRefused) return;
      isRefused = true;
      refuse(call);
    };
    await world.after(MINUTE);
    expect(texts(world)).toEqual([['C2', 'Three']]);
    expect(world.warnings).toEqual(['GitHub refused the answer to comment C1: answer did not work']);
    await minutes(world, 3);
    expect(texts(world)).toEqual([
      ['C2', 'Three'],
      ['C1', 'Two'],
    ]);
    expect([resolved(world), states(world)]).toEqual([
      [true, true],
      ['C0 answered', 'C1 answered', 'C2 answered'],
    ]);
  });

  it.each(['unreachable', 'signed_out'] as const)('the others wait too when GitHub is %s', async (problem) => {
    const world = await toldWorld(['Why?', 'T1'], ['Why?', 'T2']);
    finish(world, ['One', 'Two']);
    let tries = 0;
    world.github.failsAt(problem, 'answer');
    const fail = world.github.before;
    world.github.before = (call) => {
      if (call === 'answer') tries += 1;
      fail(call);
    };
    await world.after(MINUTE);
    expect([tries, world.warnings]).toEqual([1, [`The comments of run ${world.run.id} wait for GitHub: answer did not work`]]);
    world.github.works();
    await world.after(59);
    expect(texts(world)).toEqual([]);
    await world.after(1);
    expect(texts(world)).toEqual([
      ['C0', 'One'],
      ['C1', 'Two'],
    ]);
  });
});

describe('what may be shown in public', () => {
  const aFileOf = (bytes: number): string => {
    const start = '{"1": "Because", "2": "';
    return `${start}${'a'.repeat(bytes - start.length - 2)}"}`;
  };

  const answerOf = async (prepare: (world: RequestWorld) => void): Promise<RequestWorld> => {
    const world = await toldWorld(['Why?', 'T1']);
    prepare(world);
    await world.after(MINUTE);
    return world;
  };

  it.each([
    ['is no JSON', '{"1": '],
    ['is a list', '["Because"]'],
    ['has something else than texts', '{"1": "Because", "2": 3}'],
    ['names no such comment', '{"99": "Because"}'],
    ['is blank', '{"1": " \\u001c\\n"}'],
    ['is one byte too long', aFileOf(256_001)],
  ])('a file that %s is no answer', async (_, content) => {
    const world = await answerOf((each) => each.files.answer(each.work(ONE), content));
    expect(world.database.all(sql`SELECT id FROM run_comments`)).toEqual([{ id: 1 }]);
    expect(texts(world)).toEqual([['C0', null]]);
  });

  it('a file of exactly 256,000 bytes is read', async () => {
    const world = await answerOf((each) => each.files.answer(each.work(ONE), aFileOf(256_000)));
    expect(texts(world)).toEqual([['C0', 'Because']]);
  });

  it('a forbidden phrase or a secret is not shown', async () => {
    const forbidden = await answerOf((world) => {
      finish(world, ['Because of Acme-Corp']);
      world.phrases = () => Promise.resolve(new ForbiddenPhrases(['acme corp']));
    });
    expect(texts(forbidden)).toEqual([['C0', null]]);
    const secret = await answerOf((world) => {
      finish(world, ['The key is abc123']);
      world.secrets.secret = 'abc123';
    });
    expect(texts(secret)).toEqual([['C0', null]]);
    expect(secret.secrets.searched).toEqual([{ where: 'an answer', text: 'The key is abc123', path: null }]);
  });

  it('a file that the executor cannot read is no answer', async () => {
    const world = await answerOf((each) => {
      finish(each, ['Because']);
      each.files.problem = new ExecutorFailedError('Permission denied');
    });
    expect(texts(world)).toEqual([['C0', null]]);
  });

  it.each([
    ['the computer is away', (world: RequestWorld, problem: Error) => void (world.files.problem = problem), new NodeUnavailableError()],
    [
      'the search for secrets fails',
      (world: RequestWorld, problem: Error) => void (world.secrets.problem = problem),
      new ExecutorFailedError('x'),
    ],
    [
      'the list cannot be read',
      (world: RequestWorld, problem: Error) => void (world.phrases = () => Promise.reject(problem)),
      new Error('EACCES'),
    ],
  ])('nothing is published while %s', async (_, breaks, problem) => {
    const world = await answerOf((each) => {
      finish(each, ['Because']);
      breaks(each, problem);
    });
    expect(texts(world)).toEqual([]);
    expect(world.errors).toEqual([[`The comments of run ${world.run.id} were not read`, problem]]);
    world.files.problem = world.secrets.problem = null;
    world.phrases = () => Promise.resolve(new ForbiddenPhrases([]));
    await world.after(MINUTE);
    expect(texts(world)).toEqual([['C0', 'Because']]);
  });

  it('a forbidden answer also waits for a search that fails', async () => {
    const world = await answerOf((each) => {
      finish(each, ['Because of Acme-Corp']);
      each.phrases = () => Promise.resolve(new ForbiddenPhrases(['acme corp']));
      each.secrets.problem = new ExecutorFailedError('broken');
    });
    expect(texts(world)).toEqual([]);
    expect(world.errors).toHaveLength(1);
  });

  it('answers wait for the search for secrets, and new comments do not', async () => {
    const world = await answerOf((each) => {
      finish(each, ['Because']);
      each.secrets.ready = false;
      each.github.write('Another', 'T2');
    });
    expect([texts(world), states(world), world.errors]).toEqual([[], ['C0 sent', 'C1 open'], []]);
    world.secrets.ready = true;
    await world.after(MINUTE);
    expect(texts(world)).toEqual([['C0', 'Because']]);
  });
});

it('a stop is no error, and nothing is written after it', async () => {
  const world = await toldWorld(['Why?', 'T1']);
  finish(world, ['Because']);
  world.github.before = (call) => {
    if (call !== 'answer') return;
    world.stopped.abort();
    throw new Error('stopped');
  };
  await world.after(MINUTE);
  expect([world.errors, world.warnings, states(world)]).toEqual([[], [], ['C0 sent']]);
});

it.each([
  ['answer', 0, [[], false]],
  ['resolve', 1, [[['C0', 'Because']], false]],
] as const)('a stop before the %s lets GitHub do nothing more', async (_, before, expected) => {
  const world = await toldWorld(['Why?', 'T1']);
  finish(world, ['Because']);
  await minutes(world, before);
  world.github.after = (call) => {
    if (call === 'comments') world.stopped.abort();
  };
  await world.after(MINUTE);
  expect(world.stopped.signal.aborted).toBe(true);
  expect([texts(world), ...resolved(world)]).toEqual(expected);
  expect([world.errors, world.warnings]).toEqual([[], []]);
});
