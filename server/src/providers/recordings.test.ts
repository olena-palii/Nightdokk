import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProviderPort } from '../core/providers.ts';
import { AntigravityProvider } from './antigravity.ts';
import { ClaudeProvider } from './claude.ts';
import { CodexProvider } from './codex.ts';

const CLAUDE = new ClaudeProvider('claude');
const CODEX = new CodexProvider('codex');
const ANTIGRAVITY = new AntigravityProvider('agy');
const FOLDER = path.join(import.meta.dirname, '../../../scripts/parser-recordings');
const RECORDINGS = {
  claude: readFileSync(path.join(FOLDER, 'claude.jsonl'), 'utf8'),
  'claude-limits': readFileSync(path.join(FOLDER, 'claude-limits.jsonl'), 'utf8'),
  codex: readFileSync(path.join(FOLDER, 'codex.jsonl'), 'utf8'),
  'codex-limits': readFileSync(path.join(FOLDER, 'codex-limits.jsonl'), 'utf8'),
  antigravity: readFileSync(path.join(FOLDER, 'antigravity.jsonl'), 'utf8'),
  'antigravity-limits': readFileSync(path.join(FOLDER, 'antigravity-limits.jsonl'), 'utf8'),
};

const limitsOf =
  (provider: ProviderPort) =>
  (line: string): unknown => {
    try {
      return provider.limitQuestion()?.readAnswer(line);
    } catch (error) {
      return { error: error instanceof Error ? error.message : error };
    }
  };

const PARSERS: Readonly<Record<keyof typeof RECORDINGS, (line: string) => unknown>> = {
  claude: (line) => CLAUDE.parseStreamLine(line),
  'claude-limits': limitsOf(CLAUDE),
  codex: (line) => CODEX.parseStreamLine(line),
  'codex-limits': limitsOf(CODEX),
  antigravity: (line) => ANTIGRAVITY.parseStreamLine(line),
  'antigravity-limits': limitsOf(ANTIGRAVITY),
};

const result = '"type":"result","subtype":"success","is_error":false';
const tokens = (input: string): string =>
  `{${result},"modelUsage":{"m":{"inputTokens":${input},"outputTokens":0,"cacheReadInputTokens":0,"cacheCreationInputTokens":0}}}`;
const warning = (shape: string): unknown => [{ kind: 'warning', shape }];
const completed = { kind: 'completed' };
const readAt = (resetsAt: string): string =>
  `{"type": "control_response", "response": {"subtype": "success", "request_id": "nightdokk-limits", "response": {"rate_limits_available": true, "rate_limits": {"five_hour": {"utilization": 10, "resets_at": ${resetsAt}}, "seven_day": null}}}}`;

const ON_PURPOSE: readonly { readonly line: string; readonly reason: string; readonly result: unknown }[] = [
  {
    line: `{${result},"duration_ms":NaN}`,
    reason: 'NaN is not JSON',
    result: warning('non_json'),
  },
  {
    line: tokens('1000.0'),
    reason: '1000.0 is accepted as a whole number',
    result: [
      {
        kind: 'token_usage',
        model: 'm',
        counts: { input_tokens: 1000, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 },
        total_of: 'm',
      },
      completed,
    ],
  },
  {
    line: tokens('9007199254740994'),
    reason: 'a whole number over 2^53 is refused as a count',
    result: warning('result/success'),
  },
  {
    line: '\ufeff{"type":"system","subtype":"api_retry"}',
    reason: 'a warning about a line after a byte order mark has its real shape',
    result: warning('system/api_retry'),
  },
  {
    line: '{"type":"system","subtype":"api_retry"}\u001c',
    reason: 'the character \\x1c at the end of a line stays',
    result: warning('non_json'),
  },
  {
    line: '{"type":"system","subtype":"init","session_id":"\\ud800"}',
    reason: 'half of a surrogate pair is accepted',
    result: [{ kind: 'session_id', session_id: '\ud800' }],
  },
  {
    line: readAt('"1784000000"'),
    reason: "a reset time of Claude's limits is not read as seconds since 1970 in a string",
    result: null,
  },
  {
    line: '{"id": 1, "result": {"rateLimits": {"primary": {"usedPercent": 10, "windowDurationMins": 300, "resetsAt": "1784000000"}}}}',
    reason: "a reset time of Codex's limits is not read as seconds since 1970 in a string",
    result: null,
  },
  {
    line: '{"status": "SUCCESS", "command": {"name": "usage", "data": {"groups": [{"buckets": [{"id": "gemini-5h", "window": "5h", "remaining_fraction": 0.5, "reset_time": "1784000000"}]}]}}}',
    reason: "a reset time of Antigravity's limits is not read as seconds since 1970 in a string",
    result: null,
  },
];

interface Row {
  readonly parser: keyof typeof RECORDINGS;
  readonly line: string;
  readonly result: unknown;
}

const rows = (parser: keyof typeof RECORDINGS): Row[] =>
  RECORDINGS[parser]
    .split('\n')
    .filter((text) => text !== '')
    .map((text) => JSON.parse(text) as Partial<Row>)
    .filter((row): row is Row => row.line !== undefined)
    .map(({ line, result: recorded }) => ({ parser, line, result: recorded }));

const ALL = (Object.keys(RECORDINGS) as (keyof typeof RECORDINGS)[]).flatMap(rows);

describe('the recorded results of the Python parsers', () => {
  it('are all compared', () => {
    const recorded = readdirSync(FOLDER).filter((name) => name.endsWith('.jsonl'));
    expect(recorded.sort()).toEqual(
      Object.keys(RECORDINGS)
        .map((parser) => `${parser}.jsonl`)
        .sort(),
    );
  });

  it('are read the same way, line by line', () => {
    const purposely = new Set(ON_PURPOSE.map(({ line }) => line));
    for (const { parser, line, result: recorded } of ALL.filter((row) => !purposely.has(row.line))) {
      expect(PARSERS[parser](line), `${parser}: ${line}`).toEqual(recorded);
    }
  });

  it.each(ON_PURPOSE)('differ on purpose: $reason', ({ line, result: expected }) => {
    const found = ALL.filter((row) => row.line === line);
    expect(found).not.toEqual([]);
    for (const { parser, result: recorded } of found) {
      expect(PARSERS[parser](line)).toEqual(expected);
      expect(recorded).not.toEqual(expected);
    }
  });
});
