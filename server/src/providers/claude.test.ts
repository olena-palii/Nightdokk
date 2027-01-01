import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProviderEvent } from '../core/providers.ts';
import type { LimitWindowKind } from '../core/usage.ts';
import { ClaudeProvider } from './claude.ts';
import { recordedLine } from './record.ts';

const CLAUDE = new ClaudeProvider('/opt/bin/claude');
const FIXTURES = path.join(import.meta.dirname, '../../../backend/tests/fixtures/providers/claude');
const RECORDINGS = {
  'connection-lost': readFileSync(path.join(FIXTURES, 'connection-lost.jsonl'), 'utf8'),
  'conversation-gone': readFileSync(path.join(FIXTURES, 'conversation-gone.jsonl'), 'utf8'),
  'documented-run': readFileSync(path.join(FIXTURES, 'documented-run.jsonl'), 'utf8'),
  'failed-start': readFileSync(path.join(FIXTURES, 'failed-start.jsonl'), 'utf8'),
  'hook-stopped': readFileSync(path.join(FIXTURES, 'hook-stopped.jsonl'), 'utf8'),
  'not-logged-in': readFileSync(path.join(FIXTURES, 'not-logged-in.jsonl'), 'utf8'),
  'signed-out': readFileSync(path.join(FIXTURES, 'signed-out.jsonl'), 'utf8'),
  'silent-connection': readFileSync(path.join(FIXTURES, 'silent-connection.jsonl'), 'utf8'),
};

const parse = (line: string): readonly ProviderEvent[] => CLAUDE.parseStreamLine(line);
const parseObject = (line: object): readonly ProviderEvent[] => parse(JSON.stringify(line));
const parseFixture = (name: keyof typeof RECORDINGS): ProviderEvent[] => RECORDINGS[name].split('\n').flatMap(parse);
const usage = (model: string, total: string, [input, output, read, write]: readonly number[]): unknown => ({
  kind: 'token_usage',
  model,
  counts: { input_tokens: input, output_tokens: output, cache_read_tokens: read, cache_write_tokens: write },
  total_of: total,
});
const toolCall = (name: string): ProviderEvent => ({ kind: 'tool_call', name, running: true });
const toolResult: ProviderEvent = { kind: 'tool_result', count: 1 };
const completed: ProviderEvent = { kind: 'completed' };
const failed = (message: string): ProviderEvent => ({ kind: 'error', message });
const overloaded: ProviderEvent = { kind: 'rate_limit', resets_at: null, window: null, overloaded: true };
const claudeResult = (fields: object): readonly ProviderEvent[] =>
  parseObject({ type: 'result', subtype: 'success', is_error: false, result: 'Hello', ...fields });
const tokensInAndOut = { inputTokens: 12, outputTokens: 8, cacheReadInputTokens: 4, cacheCreationInputTokens: 2 };

describe('Claude', () => {
  it('claude stream', () => {
    expect(parse('{"type":"system","subtype":"init","session_id":"session-1"}')).toEqual([{ kind: 'session_id', session_id: 'session-1' }]);
    const content = [
      { type: 'tool_use', name: 'Read' },
      { type: 'tool_use', name: 'AskUserQuestion', input: { questions: [{ question: 'Continue?' }] } },
    ];
    expect(parseObject({ type: 'assistant', message: { content } })).toEqual([
      toolCall('Read'),
      { kind: 'waiting_input', prompt: 'Continue?' },
    ]);
    expect(claudeResult({ result: undefined, modelUsage: { 'claude-sonnet': tokensInAndOut } })).toEqual([
      usage('claude-sonnet', 'claude-sonnet', [12, 8, 4, 2]),
      completed,
    ]);
  });

  it('claude records the version that an alias ran', () => {
    const opus = { canonicalModel: 'claude-opus-5-6', ...tokensInAndOut };
    expect(claudeResult({ modelUsage: { opus } })).toEqual([usage('claude-opus-5-6', 'opus', [12, 8, 4, 2]), completed]);
  });

  it('claude budget error is a cost stop', () => {
    expect(parse('{"type":"result","subtype":"error_max_budget_usd","is_error":true}')).toEqual([
      { kind: 'stop', stop: 'cost_limit', message: 'error_max_budget_usd' },
    ]);
  });

  it.each<[string, LimitWindowKind | null]>([
    ['five_hour', '5h'],
    ['seven_day', '7d'],
    ['seven_day_opus', null],
  ])('claude names the window that is used up: %s', (rateLimitType, window) => {
    const info = { status: 'rejected', resetsAt: 1760000000, rateLimitType };
    expect(parseObject({ type: 'rate_limit_event', rate_limit_info: info })).toEqual([
      { kind: 'rate_limit', resets_at: '2025-10-09T08:53:20.000Z', window, overloaded: false },
    ]);
  });

  it('claude rejected limit with reset', () => {
    const info = { resetsAt: 1760000000 };
    expect(parseObject({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', ...info } })).toEqual([
      { kind: 'rate_limit', resets_at: '2025-10-09T08:53:20.000Z', window: null, overloaded: false },
    ]);
    expect(parseObject({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', ...info } })).toEqual([]);
  });

  it('resume commands', () => {
    expect(CLAUDE.buildCommand('-prompt', 'abc', 'autonomous')).toEqual([
      '/opt/bin/claude',
      '--print',
      '--dangerously-skip-permissions',
      '--disallowedTools',
      'WebFetch,WebSearch,Monitor,ScheduleWakeup,CronCreate,Workflow',
      '--output-format',
      'stream-json',
      '--verbose',
      '--resume',
      'abc',
      '--',
      '-prompt',
    ]);
    expect(CLAUDE.buildCommand('prompt', null, 'autonomous')).toContain('--dangerously-skip-permissions');
    expect(() => CLAUDE.buildCommand('prompt', null, 'invalid')).toThrow('Unsupported Claude mode: invalid');
  });

  it('names the model before the resumed conversation', () => {
    const command = new ClaudeProvider('claude', 'opus').buildCommand('prompt', 'abc', 'autonomous');
    expect(command.slice(-6)).toEqual(['--model', 'opus', '--resume', 'abc', '--', 'prompt']);
  });

  it('names the hosts of Claude', () => {
    expect([...CLAUDE.apiHosts]).toEqual(['api.anthropic.com', 'platform.claude.com']);
    expect(CLAUDE.aiHost).toBe('api.anthropic.com');
  });

  const disallowed = (resume: string | null): string[] => {
    const command = CLAUDE.buildCommand('prompt', resume, 'autonomous');
    return command[command.indexOf('--disallowedTools') + 1]?.split(',') ?? [];
  };

  it('claude gets no tool that works on after its answer', () => {
    for (const resume of [null, 'abc']) {
      expect(disallowed(resume)).toEqual(expect.arrayContaining(['Monitor', 'ScheduleWakeup', 'CronCreate', 'Workflow']));
    }
  });

  it('every provider gets its web tools turned off: Claude', () => {
    for (const resume of [null, 'abc']) {
      expect(disallowed(resume)).toEqual(expect.arrayContaining(['WebFetch', 'WebSearch']));
    }
  });

  it('recorded output of Claude has no warnings', () => {
    expect(readdirSync(FIXTURES).sort()).toEqual(Object.keys(RECORDINGS).map((name) => `${name}.jsonl`));
    for (const name of Object.keys(RECORDINGS) as (keyof typeof RECORDINGS)[]) {
      const events = parseFixture(name);
      expect(events, name).not.toEqual([]);
      expect(
        events.filter(({ kind }) => kind === 'warning'),
        name,
      ).toEqual([]);
    }
  });

  it('the recorder keeps what the reader decides on in every recorded line', () => {
    const decisions = (line: string): string[] => parse(line).map((event) => (event.kind === 'warning' ? event.shape : event.kind));
    for (const line of Object.values(RECORDINGS).flatMap((recording) => recording.split('\n'))) {
      expect(decisions(recordedLine(line)), line).toEqual(decisions(line));
    }
  });

  it('claude runs', () => {
    expect(parseFixture('documented-run').slice(1)).toEqual([
      toolCall('Read'),
      toolResult,
      toolCall('Bash'),
      toolResult,
      usage('claude-haiku-5-5', 'claude-haiku-5-5', [12, 8, 4, 2]),
      completed,
    ]);
  });

  it.each([
    ['signed-out', 'Failed to authenticate'],
    ['not-logged-in', 'Not logged in'],
  ] as const)('claude says in two ways that it is signed out: %s', (recording, message) => {
    const signedOut = parseFixture(recording).at(-1);
    expect(signedOut).toMatchObject({ kind: 'stop', stop: 'sign_in' });
    expect(signedOut?.kind === 'stop' && signedOut.message.startsWith(message)).toBe(true);
  });

  it('claude explains that the conversation is gone', () => {
    const events = parseFixture('conversation-gone');
    expect(events).toEqual([
      {
        kind: 'conversation_lost',
        message:
          'Claude could not find the conversation of this session, so the session cannot continue. ' +
          "The agent's files and commits are still in the session's folder. " +
          'Start a new session and tell it what is left to do.',
      },
    ]);
  });

  it('claude says why it could not start', () => {
    expect(parseFixture('failed-start')).toEqual([failed("EEXIST: file already exists, mkdir '/tmp/claude-1000'")]);
  });

  it('claude that a hook stopped at work has not finished', () => {
    expect(parseFixture('hook-stopped').slice(1)).toEqual([
      toolCall('Bash'),
      toolResult,
      usage('claude-opus-5-5', 'claude-opus-5-5', [10, 5, 0, 0]),
      failed('Claude stopped before it finished its answer: hook_stopped'),
    ]);
  });

  it.each([null, 'completed', 'stop_hook_prevented'])('claude finishes with a normal end: %s', (reason) => {
    expect(claudeResult({ terminal_reason: reason, num_turns: 1 })).toEqual([completed]);
  });

  it('an empty claude result without a turn is no end', () => {
    const counts = { inputTokens: 1, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 };
    expect(claudeResult({ num_turns: 0, result: '', modelUsage: { 'claude-opus-5-5': counts } })).toEqual([]);
    expect(claudeResult({ num_turns: 0, result: '## Context Usage' })).toEqual([completed]);
    expect(claudeResult({ num_turns: 1, result: '' })).toEqual([completed]);
  });

  it('a lost connection is no failure of the agent', () => {
    const events = parseFixture('connection-lost');
    expect(events[0]?.kind).toBe('session_id');
    const lost = events.at(-1);
    expect(lost?.kind).toBe('connection_lost');
    expect(lost).toHaveProperty('message', expect.stringMatching(/^API Error: Couldn't connect/));
    expect(events.filter(({ kind }) => kind === 'error' || kind === 'completed')).toEqual([]);
  });

  it.each([
    'This service has been disabled in this account for violation of Terms of Service',
    'Failed to authenticate',
    'Your organization has been disabled',
  ])('a refusal of Claude is no lost connection: %s', (message) => {
    for (const status of [401, 403]) {
      const events = claudeResult({ is_error: true, result: message, api_error_status: status });
      expect(events).toHaveLength(1);
      expect(['error', 'stop']).toContain(events[0]?.kind);
      expect(events[0]).toHaveProperty('message', message);
    }
  });

  it('a claude answer without a clear cause stays an error', () => {
    expect(parseFixture('silent-connection').at(-1)?.kind).toBe('error');
  });

  it.each([400, 500, 503])('an answer of the service is never a lost connection: %i', (status) => {
    const fields = { is_error: true, result: 'API Error', api_error: 'connection_failed', api_error_status: status };
    expect(claudeResult(fields).map(({ kind }) => kind)).not.toContain('connection_lost');
  });

  it('a changed line is reported with its shape', () => {
    expect(parse('{"type":"system","subtype":"brand_new"}\n')).toEqual([{ kind: 'warning', shape: 'system/brand_new' }]);
  });

  it('a new claude content block does not hide the others', () => {
    const content = [{ type: 'new' }, { type: 'tool_use', name: 'Read' }];
    expect(parseObject({ type: 'assistant', message: { content } })).toEqual([
      { kind: 'warning', shape: 'assistant content/new' },
      toolCall('Read'),
    ]);
  });

  it.each(['permission_denied', 'model_refusal_no_fallback'])('a claude line that signals trouble is a warning: %s', (subtype) => {
    expect(parseObject({ type: 'system', subtype, message: 'secret' })).toEqual([{ kind: 'warning', shape: `system/${subtype}` }]);
  });

  it.each<[object, ProviderEvent]>([
    [{ subtype: 'error_max_turns' }, { kind: 'retry', reason: 'turn_limit', message: 'error_max_turns' }],
    [
      { api_error_status: 503, result: 'x' },
      { kind: 'retry', reason: 'transient', message: 'x' },
    ],
    [{ api_error_status: 429 }, overloaded],
    [{ api_error_status: 529 }, overloaded],
    [{ result: 'API Error: Repeated 529 Overloaded errors' }, overloaded],
  ])('claude failed turns are told apart: %o', (fields, event) => {
    expect(parseObject({ type: 'result', subtype: 'success', is_error: true, ...fields })).toEqual([event]);
  });

  it('claude refusal asks the user and a bad request fails', () => {
    expect(parse('{"type":"result","subtype":"success","is_error":false,"stop_reason":"refusal"}')).toEqual([
      { kind: 'waiting_input', prompt: 'Claude declined this request: no reason given' },
    ]);
    expect(claudeResult({ is_error: true, api_error_status: 400, result: 'x' })).toEqual([failed('x')]);
  });

  it('claude refusal applies only to a result that is not an error', () => {
    expect(claudeResult({ is_error: true, stop_reason: 'refusal', result: 'x' })).toEqual([failed('x')]);
  });

  it('claude status above 599 is not a server error', () => {
    expect(claudeResult({ is_error: true, api_error_status: 600, result: 'x' })).toEqual([failed('x')]);
  });
});
