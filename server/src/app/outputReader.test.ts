import { expect, it, vi } from 'vitest';
import { ExecutorFailedError, NodeUnavailableError } from '../core/errors.ts';
import { inNewContext } from '../core/lock.ts';
import { DomainEvent } from '../core/events.ts';
import { AntigravityProvider } from '../providers/antigravity.ts';
import { ClaudeProvider } from '../providers/claude.ts';
import { CodexProvider } from '../providers/codex.ts';
import { ReadingWorld } from '../test/readingWorld.ts';
import { stoppedBy, whileRunning } from './stops.ts';

const HOUR = 3_600_000;
const FAR = { maxEvents: 1000, maxBytes: 100_000 };
const payloads = (world: ReadingWorld, kind: DomainEvent['kind']): unknown[] =>
  world.records.events.listEvents(world.session.id, { kind }).map(({ payload_json }) => JSON.parse(payload_json) as unknown);

async function readAndBreakOff(world: ReadingWorld, ...lines: string[]): Promise<void> {
  world.isCutOff = true;
  await expect(world.read(...lines)).rejects.toThrow('log connection interrupted');
  world.isCutOff = false;
}

it('the output is saved as it came, and only its meaning is in the database', async () => {
  const world = new ReadingWorld();
  expect(await world.read('id', 'raw agent output', 'progress', 'done')).toMatchObject({
    state: 'completed',
    provider_session_id: 'provider-id',
    stream_line_offset: 4,
    last_activity_at: world.world.now,
  });
  expect(world.savedText()).toBe('id\nraw agent output\nprogress\ndone\n');
  expect(world.world.eventKinds()).toEqual(['tool_call', 'state_changed']);
  expect(payloads(world, 'tool_call')).toEqual([{ name: 'read' }]);
  const counts = { input_tokens: 7, output_tokens: 4, cache_read_tokens: 0, cache_write_tokens: 0 };
  expect(world.records.usage.usageByModel(world.session.id)).toEqual(new Map([[null, counts]]));
});

it.each([
  ['wait', { state: 'waiting_input', error_message: null }],
  ['overspent', { state: 'failed', error_message: 'Budget used', stop: { number: 1, kind: 'cost_limit', acknowledged: false } }],
  ['signed out', { state: 'paused_limit', stop: null }],
  ['lost', { state: 'paused_limit' }],
  ['broken', { state: 'failed', error_message: 'Something went wrong', stop: null }],
  ['forgotten', { state: 'failed', error_message: 'No such conversation' }],
])('a line that ends the work ends the session and stops its container: %s', async (line, expected) => {
  const world = new ReadingWorld();
  expect(await world.read('id', line, 'never read')).toMatchObject(expected);
  expect(world.savedText()).toBe(`id\n${line}\n`);
  expect(world.linesRead).toBe(2);
  expect(world.world.podman.calls).toContain('stop c1');
  expect(world.session.recovery.conversation_lost).toBe(line === 'forgotten');
  if (line === 'signed out') expect(world.session.recovery.problem).toEqual({ kind: 'signed_out', error: 'Failed to authenticate' });
  if (line === 'wait') expect(payloads(world, 'input_requested')).toEqual([{ prompt: 'Which file?' }]);
});

it.each([
  ['signed out', { error_message: 'Failed to authenticate', stop: { number: 1, kind: 'sign_in', acknowledged: false } }],
  ['lost', { error_message: 'Could not connect', stop: null }],
])('a session without a conversation fails with the message: %s', async (line, expected) => {
  expect(await new ReadingWorld().read(line)).toMatchObject({ state: 'failed', ...expected });
});

it('an unknown line is visible in the session once', async () => {
  const world = new ReadingWorld();
  await world.read('id', 'new a', 'new a', 'new b', 'done');
  expect(payloads(world, 'warning')).toEqual([
    { shape: 'a', provider: 'codex', stream_offset: 3 },
    { shape: 'b', provider: 'codex', stream_offset: 15 },
  ]);
});

it('warnings past the limit leave one truncation marker', async () => {
  const world = new ReadingWorld({ maxBytes: 1000 });
  await world.read(...Array.from({ length: 23 }, (_, number) => `new ${String(number)}`));
  const shapes = payloads(world, 'warning').map((payload) => (payload as { shape: string }).shape);
  expect(shapes).toEqual([...Array.from({ length: 20 }, (_, number) => String(number)), '(truncated)']);
});

it('a suppressed warning does not count towards the event limit', async () => {
  const world = new ReadingWorld({ maxEvents: 2 });
  await readAndBreakOff(world, 'new a', 'tool');
  await readAndBreakOff(world, 'new a', 'tool', 'new a');
  expect(world.session.state).toBe('running');
  expect(await world.read('new a', 'tool', 'new b')).toMatchObject({ state: 'failed', error_message: 'Session output limit exceeded' });
});

it.each([
  ['one line', ['x'.repeat(64)], ''],
  ['several lines', ['id', 'x'.repeat(40), 'y'.repeat(30)], `id\n${'x'.repeat(40)}\n`],
  ['a line that ends the work', ['x'.repeat(60), 'done'], `${'x'.repeat(60)}\n`],
])('too much output fails the session and stops its container: %s', async (_, lines, kept) => {
  const world = new ReadingWorld();
  expect(await world.read(...lines)).toMatchObject({ state: 'failed', error_message: 'Session output limit exceeded' });
  expect(world.world.podman.running(world.session.id)).toEqual([]);
  expect(world.savedText()).toBe(kept);
});

it('output up to the limit is kept', async () => {
  expect(await new ReadingWorld().read('x'.repeat(58), 'done')).toMatchObject({ state: 'completed' });
});

it.each([
  [0, { state: 'failed', error_message: 'The agent stopped before it finished its answer' }],
  [1, { state: 'failed', error_message: 'Container exit code: 1' }],
  [null, { state: 'failed', error_message: 'Container exit code: None' }],
  [137, { state: 'paused_limit', error_message: null }],
])('an output without an ending ends by the exit code: %s', async (code, expected) => {
  const world = new ReadingWorld();
  world.exitCode = code;
  expect(await world.read('id', 'tool')).toMatchObject(expected);
});

it.each([0, 137, 143])('an answer that had ended is done however the container ends: %s', async (code) => {
  const world = new ReadingWorld();
  world.exitCode = code;
  expect((await world.read('id', 'done')).state).toBe('completed');
});

it('an agent stopped from outside goes on three times, and only with a conversation', async () => {
  const world = new ReadingWorld();
  world.exitCode = 143;
  const waits: number[] = [];
  for (let stop = 0; stop < 3; stop += 1) {
    const paused = await world.read('id');
    waits.push(Date.parse(paused.paused_limit?.resume_at ?? '') - Date.parse(world.world.now));
    world.goOn();
  }
  expect(waits).toEqual([10_000, 30_000, 90_000]);
  expect(await world.read('id')).toMatchObject({ state: 'failed', error_message: 'Container exit code: 143' });
  const other = new ReadingWorld();
  other.exitCode = 143;
  expect((await other.read('tool')).state).toBe('failed');
});

it('the reason is known while an agent reconnects by itself', async () => {
  const world = new ReadingWorld();
  const problems: (string | undefined)[] = [];
  for (const lines of [[], ['new noise'], ['new noise', 'tool']]) {
    await readAndBreakOff(world, 'id', 'reconnecting', ...lines);
    problems.push(world.session.recovery.problem?.kind);
  }
  expect(problems).toEqual(['no_connection', 'no_connection', undefined]);
  expect(world.session.state).toBe('running');
});

it('open tool calls are counted over several readings', async () => {
  const world = new ReadingWorld();
  await readAndBreakOff(world, 'id', 'tool');
  expect(world.session.open_tool_calls).toBe(1);
  await readAndBreakOff(world, 'id', 'tool', 'tool done');
  expect(world.session.open_tool_calls).toBe(0);
  expect(world.requests.map(({ after, follow, max_bytes }) => [after, follow, max_bytes])).toEqual([
    [0, true, null],
    [2, true, null],
  ]);
});

it('a second reader saves no line again that had a meaning', async () => {
  const world = new ReadingWorld();
  await Promise.all([world.read('id', 'progress', 'tool', 'done'), world.read('id', 'progress', 'tool', 'done')]);
  expect(world.savedText()).toBe('id\nprogress\ntool\ndone\n');
  expect(world.world.eventKinds()).toEqual(['tool_call', 'tool_call', 'state_changed']);
  expect(world.session.state).toBe('completed');
});

it('nothing after the end of the work counts, also in the same line', async () => {
  const world = new ReadingWorld();
  await world.read('id', 'wait and work');
  expect(world.session).toMatchObject({ state: 'waiting_input', open_tool_calls: 0 });
  expect(world.world.eventKinds()).toEqual(['input_requested', 'state_changed']);
});

it('the log of an ended container is read up to the limit', async () => {
  const world = new ReadingWorld();
  world.output.noteEnded('c1');
  await world.read('id', 'done');
  expect(world.requests).toEqual([{ container: 'c1', after: 0, follow: false, max_bytes: 64 }]);
});

it.each([
  ['signed out', false],
  ['progress', true],
  ['wait', true],
  ['quota', true],
  ['done', true],
  ['new shape', null],
])('an agent shows whether its provider is signed in: %s', async (line, works) => {
  const world = new ReadingWorld();
  world.records.signIns.noteStart(world.session.id, 'codex');
  await world.read('id', line);
  expect(world.records.signIns.getSignIn('codex').works).toBe(works);
});

it('an overload slows the next starts down, and work brings them back', async () => {
  const world = new ReadingWorld();
  const { signIns } = world.records;
  signIns.noteStart(world.session.id, 'codex');
  await world.read('id', 'overloaded');
  expect(signIns.getPace('codex')).toMatchObject({ fewer: 1, worked: 0, overloaded_at: world.world.now });
  signIns.noteStart(world.session.id, 'codex');
  world.goOn();
  await world.read('id', 'done');
  expect(signIns.getPace('codex').worked).toBe(1);
});

it('a sign-out is saved together with the end it causes', async () => {
  const world = new ReadingWorld();
  world.records.signIns.noteStart(world.session.id, 'codex');
  const broken = vi.spyOn(world.records.signIns, 'noteShown').mockImplementation(() => {
    throw new Error('disk full');
  });
  await expect(world.read('id', 'signed out')).rejects.toThrow('disk full');
  expect(world.session).toMatchObject({ state: 'running', ending: false, stream_line_offset: 1 });
  broken.mockRestore();
  expect((await world.read('id', 'signed out')).state).toBe('paused_limit');
  expect(world.records.signIns.getSignIn('codex').works).toBe(false);
  expect(world.savedText()).toBe('id\nsigned out\n');
});

it.each([0, 1, 137])('a cancel during the final container check stays: %s', async (code) => {
  const world = new ReadingWorld();
  world.exitCode = code;
  world.duringInspect = () => world.world.cancel();
  expect((await world.read('id')).state).toBe('cancelled');
});

it('a cancel already sent wins over a clean exit', async () => {
  const world = new ReadingWorld();
  world.world.stops.acceptCancel(world.session.id);
  expect((await world.read('id', 'done')).state).toBe('running');
  expect(world.requests).toEqual([]);
  expect((await world.world.stops.carryOut(world.session.id)).state).toBe('cancelled');
});

it('a line that is written while the session is cancelled does not count', async () => {
  const world = new ReadingWorld();
  await readAndBreakOff(world, 'id');
  const size = world.records.events.countEvents.bind(world.records.events);
  const count = vi.spyOn(world.records.events, 'countEvents').mockImplementation((id) => {
    world.world.stops.acceptCancel(id);
    return size(id);
  });
  await world.read('id', 'tool', 'done');
  count.mockRestore();
  expect(world.savedText()).toBe('id\ntool\n');
  expect(world.session).toMatchObject({ cancelling: true, stream_line_offset: 1, open_tool_calls: 0 });
  expect(world.world.eventKinds()).toEqual([]);
});

it('no tool call is saved while a stalled session is being stopped', async () => {
  const world = new ReadingWorld();
  let reading = Promise.resolve();
  world.world.podman.pause = async (label) => {
    if (label === 'stop c1') {
      world.lines = ['tool\n'];
      reading = inNewContext(() => world.follow());
      await reading;
    }
    return 'works';
  };
  const { stops } = world.world;
  const ended = await stops.end(
    world.session.id,
    stoppedBy('stalled'),
    whileRunning(({ open_tool_calls }) => open_tool_calls === 0),
  );
  await reading;
  expect(ended.stop?.kind).toBe('stalled');
  expect(world.world.eventKinds()).toEqual(['state_changed']);
});

it('a tool call that is being written when the stall check comes keeps the session', async () => {
  const world = new ReadingWorld();
  await readAndBreakOff(world, 'id');
  const count = world.records.events.countEvents.bind(world.records.events);
  let ended: Promise<unknown> = Promise.resolve();
  const isSilent = whileRunning(({ open_tool_calls }) => open_tool_calls === 0);
  vi.spyOn(world.records.events, 'countEvents').mockImplementationOnce((id) => {
    ended = inNewContext(() => world.world.stops.end(id, stoppedBy('stalled'), isSilent));
    return count(id);
  });
  await readAndBreakOff(world, 'id', 'tool');
  await ended;
  expect(world.session).toMatchObject({ state: 'running', ending: false, open_tool_calls: 1 });
  expect(world.world.eventKinds()).toEqual(['tool_call']);
});

it('a tool call before the stall check keeps the session', async () => {
  const world = new ReadingWorld();
  await readAndBreakOff(world, 'tool');
  const isSilent = whileRunning(({ open_tool_calls }) => open_tool_calls === 0);
  expect((await world.world.stops.end(world.session.id, stoppedBy('stalled'), isSilent)).state).toBe('running');
  expect(world.world.podman.calls).not.toContain('stop c1');
});

it('the session is locked only for a line that ends it', async () => {
  const world = new ReadingWorld();
  const { turns, podman } = world.world;
  const isFree: [string, boolean][] = [];
  podman.pause = async (label) => {
    isFree.push([label, await inNewContext(() => turns.turnIfFree(world.session.id, (free) => free))]);
    return 'works';
  };
  await world.read('id', 'done');
  expect(isFree.slice(0, 3)).toEqual([
    ['read a line', true],
    ['read a line', true],
    ['list', false],
  ]);
  expect(world.logTurns.isHeld(world.session.id)).toBe(false);
});

it('a broken connection to the executor leaves the session as it was', async () => {
  const world = new ReadingWorld();
  world.world.podman.isAvailable = false;
  await expect(world.read('id')).rejects.toThrow(NodeUnavailableError);
  world.world.podman.isAvailable = true;
  world.duringInspect = () => {
    throw new ExecutorFailedError('inspect failed');
  };
  await expect(world.read('id')).rejects.toThrow('inspect failed');
  expect(world.session).toMatchObject({ state: 'running', ending: false });
});

it('a session of a provider that is gone is not read', async () => {
  const world = new ReadingWorld();
  world.provider = undefined as never;
  await expect(world.read('id')).rejects.toThrow("No provider is configured as 'codex'");
});

const claudeLines = (total: number, result: object = {}): string[] => {
  const usage = { inputTokens: total, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 };
  const line = { type: 'result', subtype: 'success', is_error: false, result: '?', modelUsage: { 'claude-sonnet-5-6': usage } };
  return ['{"type":"system","subtype":"init","session_id":"c1"}', JSON.stringify({ ...line, ...result })];
};
const recorded = (world: ReadingWorld): number =>
  [...world.records.usage.usageByModel(world.session.id).values()].reduce((sum, counts) => sum + counts.input_tokens, 0);

it('the tokens of a conversation are counted once over an answer, a failure and a restart', async () => {
  const world = new ReadingWorld(FAR);
  world.provider = new ClaudeProvider('claude', null);
  await world.read(...claudeLines(100, { stop_reason: 'refusal' }));
  expect([world.session.state, recorded(world)]).toEqual(['waiting_input', 100]);
  world.restart();
  world.goOn();
  await world.read(...claudeLines(250, { is_error: true, subtype: 'error_during_execution', api_error_status: 500 }));
  expect([world.session.state, recorded(world)]).toEqual(['paused_limit', 250]);
  world.pass(24 * HOUR);
  world.goOn();
  await world.read(...claudeLines(400));
  expect(recorded(world)).toBe(400);
});

const codexLines = (total: number): string[] => {
  const usage = { input_tokens: total, output_tokens: 0, cached_input_tokens: 0 };
  return ['{"type":"thread.started","thread_id":"c1"}', JSON.stringify({ type: 'turn.completed', usage })];
};
const antigravityLines = (total: number): string[] => {
  const result = { status: 'SUCCESS', usage: { input_tokens: total, output_tokens: 0 } };
  return ['{"event":"init","conversation_id":"c1"}', JSON.stringify({ event: 'result', result })];
};

it.each([
  ['Claude', new ClaudeProvider('claude', null), claudeLines],
  ['Codex', new CodexProvider('codex', null), codexLines],
  ['Antigravity', new AntigravityProvider('agy', null), antigravityLines],
] as const)('every provider reports the total of its conversation: %s', async (_, provider, linesOf) => {
  const world = new ReadingWorld(FAR);
  world.provider = provider;
  for (const total of [100, 200, 300]) {
    await world.read(...linesOf(total));
    expect(recorded(world)).toBe(total);
    const container_id = world.world.podman.add(world.session.id, { running: true, started: true });
    world.records.sessions.updateSession({ ...world.session, state: 'running', container_id, stream_line_offset: 0 });
  }
});

it('a reply that clears the conversation ends the session', async () => {
  const world = new ReadingWorld(FAR);
  world.provider = new ClaudeProvider('claude', null);
  await world.read(...claudeLines(100, { stop_reason: 'refusal' }));
  world.goOn();
  await world.read(
    '{"type":"conversation_reset","new_conversation_id":"c2"}',
    '{"type":"system","subtype":"init","session_id":"c2"}',
    '{"type":"result","subtype":"success","is_error":false,"num_turns":0,"result":""}',
  );
  expect([world.session.state, recorded(world)]).toEqual(['failed', 100]);
});

it('the real output of an agent is read', async () => {
  const world = new ReadingWorld(FAR);
  world.provider = new AntigravityProvider('agy', null);
  await world.read(...antigravityLines(12));
  expect([world.session.provider_session_id, recorded(world)]).toEqual(['c1', 12]);
});

const BLOCKED = { hosts: [{ host: 'evil.example', count: 3 }], more_hosts: 2 };

it('blocked hosts are reported before the session finishes', async () => {
  const world = new ReadingWorld();
  world.world.podman.blocked = BLOCKED;
  expect((await world.read('id', 'done')).state).toBe('completed');
  expect(world.world.eventKinds().slice(-2)).toEqual(['network_blocked', 'state_changed']);
  expect(payloads(world, 'network_blocked')).toEqual([BLOCKED]);
  expect(world.world.podman.calls.filter((call) => call.startsWith('release'))).toEqual(['release c1']);
});

it.each(['works', 'refused'] as const)(
  'the state is stored with its events after the network is released: the release %s',
  async (outcome) => {
    const world = new ReadingWorld();
    world.world.podman.blocked = BLOCKED;
    const seen: string[] = [];
    world.world.podman.pause = (label) => {
      if (!label.startsWith('release')) return Promise.resolve('works');
      seen.push(world.session.state);
      return Promise.resolve(outcome);
    };
    expect((await world.read('id', 'done')).state).toBe('completed');
    expect(seen).toEqual(['running']);
    expect(payloads(world, 'state_changed').at(-1)).toEqual({ state: 'completed' });
    expect(payloads(world, 'network_blocked')).toEqual(outcome === 'works' ? [BLOCKED] : []);
  },
);
