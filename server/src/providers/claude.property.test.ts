import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ProviderEvent } from '../core/providers.ts';
import { ClaudeProvider } from './claude.ts';

const PROVIDER = new ClaudeProvider('/opt/bin/claude');
const TYPES = ['system', 'assistant', 'user', 'result', 'rate_limit_event'];
const FIELDS = ['subtype', 'session_id', 'message', 'modelUsage', 'is_error', 'errors', 'result', 'rate_limit_info'] as const;
const USAGE_FIELDS = ['inputTokens', 'outputTokens', 'cacheReadInputTokens', 'cacheCreationInputTokens'] as const;
const QUIET_BLOCKS = ['text', 'thinking', 'redacted_thinking', 'server_tool_use', 'web_search_tool_result'];
const NOTICES = ['auth_status', 'conversation_reset', 'prompt_suggestion', 'tool_progress', 'tool_use_summary'];
const SYSTEM_NOTICES = [
  'api_retry',
  'background_tasks_changed',
  'commands_changed',
  'compact_boundary',
  'control_request_progress',
  'files_persisted',
  'hook_progress',
  'hook_response',
  'hook_started',
  'informational',
  'model_refusal_fallback',
  'plugin_install',
  'session_state_changed',
  'session_writes_lost',
  'status',
  'task_notification',
  'task_progress',
  'task_started',
  'task_updated',
  'thinking_tokens',
  'worker_shutting_down',
];
const QUIET_LINES: readonly object[] = [
  { type: 'user' },
  { type: 'user', message: 'hi' },
  { type: 'user', message: { content: 'hi' } },
  { type: 'user', message: { content: [{ type: 'text' }] } },
  ...SYSTEM_NOTICES.map((subtype) => ({ type: 'system', subtype })),
  { type: 'assistant', message: { content: QUIET_BLOCKS.map((type) => ({ type })) } },
  { type: 'rate_limit_event', rate_limit_info: { status: 'allowed' } },
  { type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', resetsAt: 1_760_000_000 } },
  ...NOTICES.map((type) => ({ type })),
];
const INCOMPLETE_LINES: readonly object[] = [
  { type: 'system', subtype: 'init' },
  { type: 'result', subtype: 'future', is_error: false },
  { type: 'assistant', message: { content: [{ type: 'tool_use' }] } },
  { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', input: {} }] } },
  { type: 'assistant', message: { content: 'text' } },
  { type: 'rate_limit_event', rate_limit_info: { status: 'rejected' } },
  { type: 'rate_limit_event', rate_limit_info: { status: 'allowed', resetsAt: 'soon' } },
];

const parse = (line: unknown): readonly ProviderEvent[] => PROVIDER.parseStreamLine(JSON.stringify(line));
const reported = (events: readonly ProviderEvent[]): boolean => events.some(({ kind }) => kind === 'warning');
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isAbsent = (value: unknown): boolean => value === undefined || value === null;

const FIELD_TYPES: Readonly<Record<string, (value: unknown) => boolean>> = {
  subtype: (value) => typeof value === 'string',
  session_id: (value) => typeof value === 'string',
  modelUsage: isObject,
  is_error: (value) => typeof value === 'boolean',
  errors: Array.isArray,
  result: (value) => typeof value === 'string',
  rate_limit_info: isObject,
};

const isQuietContent = (content: unknown, mayBeText: boolean): boolean => {
  if (mayBeText && typeof content === 'string') return true;
  if (!Array.isArray(content)) return false;
  const [first] = content as unknown[];
  return content.length === 0 || (content.length === 1 && isObject(first) && first.type === 'text');
};

const QUIET_IF: Readonly<Record<string, (line: Record<string, unknown>) => boolean>> = {
  user: ({ message }) => isAbsent(message) || typeof message === 'string' || (isObject(message) && isQuietContent(message.content, true)),
  system: ({ subtype }) => typeof subtype === 'string' && SYSTEM_NOTICES.includes(subtype),
  assistant: ({ message }) => isObject(message) && isQuietContent(message.content, false),
  rate_limit_event: ({ rate_limit_info: info }) =>
    isObject(info) &&
    (info.status === 'allowed' || info.status === 'allowed_warning') &&
    !['string', 'object'].includes(typeof (info.resetsAt ?? 0)),
};

const mayBeQuiet = (line: Record<string, unknown>): boolean =>
  Object.entries(FIELD_TYPES).every(([key, fits]) => isAbsent(line[key]) || fits(line[key])) &&
  QUIET_IF[String(line.type)]?.(line) === true;

const shapedObjects = fc.record(
  {
    type: fc.constantFrom(...TYPES),
    ...Object.fromEntries(FIELDS.map((field) => [field, fc.jsonValue({ maxDepth: 2 })])),
  },
  { requiredKeys: ['type'] },
);
const wholeNumber = fc.oneof(fc.integer(), fc.maxSafeInteger(), fc.double({ noNaN: true, noDefaultInfinity: true }).map(Math.trunc));
const anyText = fc.string({ unit: 'binary' });
const limit = (resetsAt: number): unknown => ({
  type: 'rate_limit_event',
  rate_limit_info: { status: 'rejected', resetsAt },
});

describe('Claude', () => {
  it('any text that is not an object is reported', () => {
    fc.assert(
      fc.property(
        anyText.filter((text) => text.trim() !== '' && !text.trimStart().startsWith('{')),
        (text) => {
          expect(reported(PROVIDER.parseStreamLine(text))).toBe(true);
        },
      ),
    );
  });

  it('a new line type is reported', () => {
    fc.assert(
      fc.property(anyText, (name) => {
        expect(reported(parse({ type: `future:${name}` }))).toBe(true);
      }),
    );
  });

  it('prompt is never read as an option', () => {
    fc.assert(
      fc.property(anyText, fc.option(anyText), (prompt, resume) => {
        const command = PROVIDER.buildCommand(prompt, resume, 'autonomous');
        expect(command.at(-1)).toBe(prompt);
        expect(command.slice(0, -1)).toContain('--');
        if (resume !== null) expect(command.slice(0, -1)).toContain(resume);
      }),
    );
  });

  it('any shape of a known line is read or reported', () => {
    fc.assert(
      fc.property(shapedObjects, (line) => {
        expect(parse(line).length > 0 || mayBeQuiet(line)).toBe(true);
      }),
    );
  });

  it('a line that says nothing new gives no event', () => {
    fc.assert(
      fc.property(fc.constantFrom(...QUIET_LINES), (line) => {
        expect(parse(line)).toEqual([]);
      }),
    );
  });

  it('a broken field is reported on a quiet line', () => {
    fc.assert(
      fc.property(fc.constantFrom(...QUIET_LINES), fc.constantFrom(...FIELDS), wholeNumber, (line, field, value) => {
        expect(reported(parse({ ...line, [field]: value }))).toBe(true);
      }),
    );
  });

  it('a known line without what it needs is reported', () => {
    fc.assert(
      fc.property(fc.constantFrom(...INCOMPLETE_LINES), (line) => {
        expect(reported(parse(line))).toBe(true);
      }),
    );
  });

  it('a new system notice is reported', () => {
    fc.assert(
      fc.property(anyText, (name) => {
        expect(reported(parse({ type: 'system', subtype: `future:${name}` }))).toBe(true);
      }),
    );
  });

  it('every content block is read or reported', () => {
    const block = fc.oneof(fc.constantFrom('text', 'thinking', 'tool_use'), anyText);
    fc.assert(
      fc.property(fc.array(block, { maxLength: 5 }), (types) => {
        const content = types.map((type) => ({ type, name: 'Read' }));
        const events = parse({ type: 'assistant', message: { content } });
        expect(events).toHaveLength(types.filter((type) => !QUIET_BLOCKS.includes(type)).length);
      }),
    );
  });

  it('session id and tool calls keep their values', () => {
    const tool = anyText.filter((name) => name !== 'AskUserQuestion');
    fc.assert(
      fc.property(anyText, fc.array(tool, { maxLength: 4 }), (sessionId, tools) => {
        expect(parse({ type: 'system', subtype: 'init', session_id: sessionId })).toEqual([{ kind: 'session_id', session_id: sessionId }]);
        const content = tools.map((name) => ({ type: 'tool_use', name }));
        expect(parse({ type: 'assistant', message: { content } })).toEqual(
          tools.map((name) => ({ kind: 'tool_call', name, running: true })),
        );
      }),
    );
  });

  it('every tool result in a message is counted', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 5 }), (count) => {
        const content = Array.from({ length: count }, () => ({ type: 'tool_result' }));
        expect(parse({ type: 'user', message: { content } })).toEqual([{ kind: 'tool_result', count }]);
      }),
    );
  });

  it('a failed result keeps its tokens and errors', () => {
    const tokens = fc.maxSafeNat();
    fc.assert(
      fc.property(tokens, tokens, tokens, tokens, (read, written, cached, write) => {
        const usage = {
          inputTokens: read,
          outputTokens: written,
          cacheReadInputTokens: cached,
          cacheCreationInputTokens: write,
        };
        const line = {
          type: 'result',
          subtype: 'error_during_execution',
          is_error: true,
          errors: ['first', 'second'],
          modelUsage: { opus: usage },
        };
        const counts = {
          input_tokens: read,
          output_tokens: written,
          cache_read_tokens: cached,
          cache_write_tokens: write,
        };
        expect(parse(line)).toEqual([
          { kind: 'token_usage', model: 'opus', counts, total_of: 'opus' },
          { kind: 'error', message: 'first\nsecond' },
        ]);
      }),
    );
  });

  it('negative token counts are reported, not counted', () => {
    const ones = Object.fromEntries(USAGE_FIELDS.map((field) => [field, 1]));
    fc.assert(
      fc.property(
        fc.constantFrom(...USAGE_FIELDS),
        wholeNumber.filter((number) => number < 0),
        (field, value) => {
          const modelUsage = { m: { ...ones, [field]: value } };
          const events = parse({ type: 'result', subtype: 'success', is_error: false, modelUsage });
          expect(reported(events)).toBe(true);
          expect(events).toHaveLength(1);
        },
      ),
    );
  });

  it('a reset time of this century is kept', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 4_000_000_000 }), (resetsAt) => {
        expect(parse(limit(resetsAt))).toEqual([
          { kind: 'rate_limit', resets_at: new Date(resetsAt * 1000).toISOString(), window: null, overloaded: false },
        ]);
      }),
    );
  });

  it('any reset time gives a limit or a report', () => {
    fc.assert(
      fc.property(wholeNumber, (resetsAt) => {
        const events = parse(limit(resetsAt));
        expect(events).toHaveLength(1);
        const [event] = events;
        if (event?.kind !== 'rate_limit') expect(reported(events)).toBe(true);
        else expect(Date.parse(event.resets_at ?? '') / 1000).toBe(resetsAt + 0);
      }),
    );
  });
});
