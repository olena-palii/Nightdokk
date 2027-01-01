import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProviderEvent } from '../core/providers.ts';
import { CodexProvider } from './codex.ts';

const CODEX = new CodexProvider('/opt/bin/codex');
const FIXTURES = path.join(import.meta.dirname, '../../../backend/tests/fixtures/providers/codex');
const RECORDINGS = {
  'failed-command': readFileSync(path.join(FIXTURES, 'failed-command.jsonl'), 'utf8'),
  reconnected: readFileSync(path.join(FIXTURES, 'reconnected.jsonl'), 'utf8'),
  run: readFileSync(path.join(FIXTURES, 'run.jsonl'), 'utf8'),
  'search-and-edit': readFileSync(path.join(FIXTURES, 'search-and-edit.jsonl'), 'utf8'),
  'unsupported-model': readFileSync(path.join(FIXTURES, 'unsupported-model.jsonl'), 'utf8'),
};
const RECORDED_WARNINGS: Partial<Record<keyof typeof RECORDINGS, readonly string[]>> = {
  reconnected: ['error reconnecting', 'item.completed/error'],
  'unsupported-model': ['item.completed/error'],
};
const LOST_THREAD = 'no rollout found for thread id 0199';
const COMPLETED_TURN = { type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: 50, output_tokens: 20 } };

const parse = (line: string): readonly ProviderEvent[] => CODEX.parseStreamLine(line);
const parseObject = (line: object): readonly ProviderEvent[] => parse(JSON.stringify(line));
const parseFixture = (name: keyof typeof RECORDINGS): ProviderEvent[] => RECORDINGS[name].split('\n').flatMap(parse);
const usage = (model: string | null, [input, output, read]: readonly number[]): unknown => ({
  kind: 'token_usage',
  model,
  counts: { input_tokens: input, output_tokens: output, cache_read_tokens: read, cache_write_tokens: 0 },
  total_of: '',
});
const toolCall = (name: string): ProviderEvent => ({ kind: 'tool_call', name, running: true });
const toolResult: ProviderEvent = { kind: 'tool_result', count: 1 };
const completed: ProviderEvent = { kind: 'completed' };
const failed = (message: string): ProviderEvent => ({ kind: 'error', message });
const limit = (overloaded: boolean): ProviderEvent => ({ kind: 'rate_limit', resets_at: null, window: null, overloaded });

describe('Codex', () => {
  it('codex stream', () => {
    const item = { type: 'command_execution', command: 'git status' };
    expect(parseObject({ type: 'thread.started', thread_id: 'thread-1' })).toEqual([{ kind: 'session_id', session_id: 'thread-1' }]);
    expect(parseObject({ type: 'item.started', item })).toEqual([toolCall('command_execution')]);
    expect(parseObject({ type: 'item.completed', item })).toEqual([toolResult]);
    expect(parseObject(COMPLETED_TURN)).toEqual([usage(null, [100, 20, 50]), completed]);
    const configured = new CodexProvider('/opt/bin/codex', 'configured');
    expect(configured.parseStreamLine(JSON.stringify(COMPLETED_TURN))).toEqual([usage('configured', [100, 20, 50]), completed]);
    expect(parseObject({ type: 'turn.failed', error: { message: 'connection closed' } })).toEqual([failed('connection closed')]);
  });

  it('resume commands', () => {
    const options = ['--json', '--dangerously-bypass-approvals-and-sandbox', '--config', 'web_search="disabled"'];
    expect(CODEX.buildCommand('-prompt', 'abc', 'autonomous')).toEqual([
      '/opt/bin/codex',
      'exec',
      'resume',
      ...options,
      '--',
      'abc',
      '-prompt',
    ]);
    expect(CODEX.buildCommand('prompt', null, 'autonomous')).toEqual(['/opt/bin/codex', 'exec', ...options, '--', 'prompt']);
    expect(() => CODEX.buildCommand('prompt', null, 'invalid')).toThrow('Unsupported Codex mode: invalid');
  });

  it('names the model before the resumed conversation', () => {
    const command = new CodexProvider('codex', 'gpt').buildCommand('prompt', 'abc', 'autonomous');
    expect(command.slice(-5)).toEqual(['--model', 'gpt', '--', 'abc', 'prompt']);
  });

  it('names the hosts of Codex', () => {
    expect([...CODEX.apiHosts]).toEqual(['chatgpt.com', 'auth.openai.com', 'api.openai.com']);
    expect(CODEX.aiHost).toBe('chatgpt.com');
  });

  it.each([null, 'abc'])('every provider gets its web tools turned off: %s', (resume) => {
    const command = CODEX.buildCommand('prompt', resume, 'autonomous');
    expect(command[command.indexOf('--config') + 1]).toBe('web_search="disabled"');
  });

  it('recorded output warns only about the recorded codex errors', () => {
    const files = readdirSync(FIXTURES).filter((name) => name.endsWith('.jsonl'));
    expect(files.sort()).toEqual(Object.keys(RECORDINGS).map((name) => `${name}.jsonl`));
    for (const name of Object.keys(RECORDINGS) as (keyof typeof RECORDINGS)[]) {
      const events = parseFixture(name);
      expect(events, name).not.toEqual([]);
      const shapes = new Set(events.flatMap((event) => (event.kind === 'warning' ? [event.shape] : [])));
      expect([...shapes].sort(), name).toEqual(RECORDED_WARNINGS[name] ?? []);
    }
  });

  it.each([
    [`Error: ${LOST_THREAD}`, `Error: ${LOST_THREAD}`],
    [JSON.stringify({ type: 'error', message: LOST_THREAD }), LOST_THREAD],
    [JSON.stringify({ type: 'turn.failed', error: { message: LOST_THREAD } }), LOST_THREAD],
  ])('each provider says that a conversation is lost: %s', (line, message) => {
    expect(parse(line)).toEqual([{ kind: 'conversation_lost', message }]);
  });

  it('an agent that reads about a lost conversation has not lost its own', () => {
    const item = { type: 'command_execution', aggregated_output: LOST_THREAD };
    expect(parseObject({ type: 'item.completed', item })).toEqual([toolResult]);
  });

  it('codex runs', () => {
    expect(parseFixture('search-and-edit').slice(1)).toEqual([
      toolCall('web_search'),
      toolResult,
      toolCall('file_change'),
      toolResult,
      usage(null, [76323, 222, 72754]),
      completed,
    ]);
    expect(parseFixture('unsupported-model')).toContainEqual(
      failed("The 'no-such-model' model is not supported when using Codex with a ChatGPT account."),
    );
  });

  it('codex that reconnects finishes its turn', () => {
    const events = parseFixture('reconnected');
    const waits = events.filter((event) => event.kind === 'reconnecting');
    expect(waits).toHaveLength(8);
    expect(waits.at(-1)?.message).toMatch(/^Reconnecting\.\.\. waiting for network/);
    expect(events.filter(({ kind }) => kind !== 'warning' && kind !== 'reconnecting')).toEqual([
      { kind: 'session_id', session_id: '01a2cdf0-e5ea-7ed2-93d4-e060aca83e7d' },
      usage(null, [10, 5, 0]),
      completed,
    ]);
  });

  it.each([
    'This service has been disabled in this account for violation of Terms of Service',
    'Failed to authenticate',
    'Your organization has been disabled',
  ])('a refusal of claude or codex is no lost connection: %s', (message) => {
    expect(parseObject({ type: 'turn.failed', error: { message } })).toEqual([failed(message)]);
  });

  it('a changed line is reported with its shape', () => {
    expect(parseObject({ type: 'item.completed', item: { type: 'hologram' } })).toEqual([
      { kind: 'warning', shape: 'item.completed/hologram' },
    ]);
  });

  it.each<[string, ProviderEvent]>([
    ['You\u2019ve hit your usage limit. Upgrade to Pro, or try again at 3:05 PM.', limit(false)],
    ["You've hit your usage limit.", limit(false)],
    ['Selected model is at capacity. Please try a different model.', limit(true)],
    ['exceeded retry limit, last status: 429 Too Many Requests, request id: 1', limit(true)],
    ['exceeded retry limit, last status: 500', failed('exceeded retry limit, last status: 500')],
    ['Your workspace is out of credits.', failed('Your workspace is out of credits.')],
  ])('codex tells a used up limit and an overload from other errors: %s', (message, event) => {
    expect(parseObject({ type: 'error', message })).toEqual([event]);
    expect(parseObject({ type: 'turn.failed', error: { message } })).toEqual([event]);
  });
});
