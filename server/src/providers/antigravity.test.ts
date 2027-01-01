import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProviderEvent } from '../core/providers.ts';
import { AntigravityProvider } from './antigravity.ts';

const ANTIGRAVITY = new AntigravityProvider('/opt/bin/agy');
const REPOSITORY = path.join(import.meta.dirname, '../../..');
const FIXTURES = path.join(REPOSITORY, 'backend/tests/fixtures/providers/antigravity');
const RECORDINGS = {
  'connection-lost': readFileSync(path.join(FIXTURES, 'connection-lost.jsonl'), 'utf8'),
  'denied-tool': readFileSync(path.join(FIXTURES, 'denied-tool.jsonl'), 'utf8'),
  run: readFileSync(path.join(FIXTURES, 'run.jsonl'), 'utf8'),
  'search-and-subagent': readFileSync(path.join(FIXTURES, 'search-and-subagent.jsonl'), 'utf8'),
  'unknown-model': readFileSync(path.join(FIXTURES, 'unknown-model.jsonl'), 'utf8'),
};
const RECORDED_WARNINGS: Partial<Record<keyof typeof RECORDINGS, readonly string[]>> = {
  'connection-lost': ['step_update/error_message'],
};
const CONTAINERFILE = readFileSync(path.join(REPOSITORY, 'containers/Containerfile'), 'utf8');
const HOOKS = readFileSync(path.join(REPOSITORY, 'containers/agy/hooks.json'), 'utf8');
const DENY_WEB_TOOLS = path.join(REPOSITORY, 'containers/agy/deny-web-tools');
const POST =
  'agent executor error: generating and executing: doRequest: error sending request: ' +
  'Post "https://cloudcode-pa.googleapis.com/v1internal:streamGenerateContent?alt=sse": ';
const BLOCKED = 'This service has been disabled in this account for violation of Terms of Service';

const parse = (line: string): readonly ProviderEvent[] => ANTIGRAVITY.parseStreamLine(line);
const parseFixture = (name: keyof typeof RECORDINGS): ProviderEvent[] => RECORDINGS[name].split('\n').flatMap(parse);
const errorWith = (message: string): readonly ProviderEvent[] =>
  parse(JSON.stringify({ event: 'result', result: { status: 'ERROR', error: message } }));
const toolCall = (name: string): ProviderEvent => ({ kind: 'tool_call', name, running: true });
const toolResult: ProviderEvent = { kind: 'tool_result', count: 1 };

interface HookGroup {
  readonly matcher: string;
  readonly hooks: readonly { readonly command: string }[];
}

describe('Antigravity', () => {
  it('resume commands', () => {
    expect(ANTIGRAVITY.buildCommand('-prompt', 'abc', 'autonomous')).toEqual([
      '/opt/bin/agy',
      '--dangerously-skip-permissions',
      '--add-dir',
      '/opt/nightdokk',
      '--output-format',
      'stream-json',
      '--resume',
      'abc',
      '--print=-prompt',
    ]);
    expect(ANTIGRAVITY.buildCommand('prompt', null, 'autonomous')).toContain('--dangerously-skip-permissions');
    expect(() => ANTIGRAVITY.buildCommand('prompt', null, 'invalid')).toThrow('Unsupported Antigravity mode: invalid');
  });

  it('names the model before the resumed conversation', () => {
    const command = new AntigravityProvider('agy', 'gemini').buildCommand('prompt', 'abc', 'autonomous');
    expect(command.slice(-5)).toEqual(['--model', 'gemini', '--resume', 'abc', '--print=prompt']);
  });

  it('names the hosts of Antigravity', () => {
    expect([...ANTIGRAVITY.apiHosts]).toEqual([
      'cloudcode-pa.googleapis.com',
      'daily-cloudcode-pa.googleapis.com',
      'oauth2.googleapis.com',
      'www.googleapis.com',
    ]);
    expect(ANTIGRAVITY.aiHost).toBe('cloudcode-pa.googleapis.com');
  });

  it.each([null, 'abc'])('every provider gets its web tools turned off: %s', (resume) => {
    const command = ANTIGRAVITY.buildCommand('prompt', resume, 'autonomous');
    expect(command[command.indexOf('--add-dir') + 1]).toBe('/opt/nightdokk');
  });

  it('the image hook denies every web tool through a root owned script', () => {
    expect(CONTAINERFILE).toContain('COPY --chmod=0644 agy/hooks.json /opt/nightdokk/.agents/hooks.json');
    expect(CONTAINERFILE).toContain('COPY --chmod=0755 agy/deny-web-tools /usr/local/bin/nightdokk-deny-web-tools');
    const hooks = JSON.parse(HOOKS) as { 'nightdokk-no-web-tools': { PreToolUse: readonly HookGroup[] } };
    const groups = hooks['nightdokk-no-web-tools'].PreToolUse;
    expect(groups).toHaveLength(1);
    expect(groups[0]?.hooks.map(({ command }) => command)).toEqual(['/usr/local/bin/nightdokk-deny-web-tools']);
    for (const input of ['', 'not json', '{"toolCall": {"name": "search_web"}}', 'longer than a pipe holds '.repeat(100_000)]) {
      const { status, stdout } = spawnSync('/bin/sh', [DENY_WEB_TOOLS], { input, encoding: 'utf8' });
      expect(status).toBe(0);
      expect(JSON.parse(stdout)).toMatchObject({ decision: 'deny' });
    }
    // eslint-disable-next-line security/detect-non-literal-regexp -- the matcher of our own image
    const matcher = new RegExp(`^(?:${groups[0]?.matcher ?? ''})$`);
    for (const tool of ['search_web', 'read_url_content', 'open_browser_url', 'browser_get_dom'])
      expect(matcher.test(tool), tool).toBe(true);
    for (const tool of ['run_command', 'view_file']) expect(matcher.test(tool), tool).toBe(false);
  });

  it('recorded output of Antigravity warns only about the recorded error', () => {
    const files = readdirSync(FIXTURES).filter((name) => name.endsWith('.jsonl'));
    expect(files.sort()).toEqual(Object.keys(RECORDINGS).map((name) => `${name}.jsonl`));
    for (const name of Object.keys(RECORDINGS) as (keyof typeof RECORDINGS)[]) {
      const events = parseFixture(name);
      expect(events, name).not.toEqual([]);
      const shapes = new Set(events.flatMap((event) => (event.kind === 'warning' ? [event.shape] : [])));
      expect([...shapes], name).toEqual(RECORDED_WARNINGS[name] ?? []);
    }
  });

  it('each provider says that a conversation is lost', () => {
    const message = 'conversation "1" not found';
    expect(errorWith(message)).toEqual([{ kind: 'conversation_lost', message }]);
  });

  it('a lost connection is no failure of the agent', () => {
    const events = parseFixture('connection-lost');
    expect(events[0]?.kind).toBe('session_id');
    const lost = events.at(-1);
    expect(lost?.kind).toBe('connection_lost');
    expect(lost).toHaveProperty('message', expect.stringMatching(/^agent executor error/));
    expect(events.filter(({ kind }) => kind === 'error' || kind === 'completed')).toEqual([]);
  });

  it.each([
    BLOCKED,
    `agent executor error: generating and executing: 403 Forbidden: ${BLOCKED}`,
    `${POST}403 Forbidden: ${BLOCKED}`,
    `${POST}Forbidden`,
    `${POST}Bad Gateway: ${BLOCKED}`,
    `${POST}${BLOCKED}: EOF`,
    `${BLOCKED}\n${POST}EOF`,
    '401 Unauthorized: sign in again',
  ])('a refused antigravity account is an error and no lost connection: %s', (message) => {
    expect(errorWith(message)).toEqual([{ kind: 'error', message }]);
  });

  it.each([
    'EOF',
    'Bad Gateway',
    'read tcp 10.0.0.2:41000->10.0.0.1:3128: read: connection reset by peer',
    'net/http: TLS handshake timeout',
  ])('an antigravity request without an answer is a lost connection: %s', (cause) => {
    expect(errorWith(POST + cause)).toEqual([{ kind: 'connection_lost', message: POST + cause }]);
  });

  it('antigravity runs', () => {
    expect(parseFixture('run')).toEqual([
      { kind: 'session_id', session_id: (JSON.parse(RECORDINGS.run.split('\n')[0] ?? '') as { conversation_id: string }).conversation_id },
      toolCall('read_file'),
      toolResult,
      toolCall('run_command'),
      toolResult,
      {
        kind: 'token_usage',
        model: null,
        counts: { input_tokens: 12345, output_tokens: 190, cache_read_tokens: 7696, cache_write_tokens: 0 },
        total_of: '',
      },
      { kind: 'completed' },
    ]);
    expect(parseFixture('search-and-subagent')).toContainEqual(toolCall('invoke_subagent'));
    const failure = parseFixture('unknown-model').at(-1);
    expect(failure?.kind).toBe('error');
    expect(failure).toHaveProperty('message', expect.stringMatching(/^invalid model selection/));
  });

  it('a changed line is reported with its shape', () => {
    expect(parse('Error: token abc123')).toEqual([{ kind: 'warning', shape: 'non_json' }]);
  });
});
