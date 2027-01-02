import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ProviderEvent } from '../core/providers.ts';
import { CodexProvider } from './codex.ts';

const PROVIDER = new CodexProvider('/opt/bin/codex');
const TYPES = ['thread.started', 'turn.started', 'item.completed', 'turn.completed', 'turn.failed', 'error'];
const FIELDS = ['thread_id', 'item', 'usage', 'error', 'message'] as const;
const ITEM_EVENTS = ['item.started', 'item.updated', 'item.completed'];
const TOOL_ITEMS = ['command_execution', 'mcp_tool_call', 'file_change', 'web_search'];
const QUIET_ITEMS = ['agent_message', 'reasoning', 'collab_tool_call', 'todo_list'];
const QUIET_LINES: readonly object[] = [
  { type: 'turn.started' },
  ...ITEM_EVENTS.flatMap((type) => QUIET_ITEMS.map((item) => ({ type, item: { type: item } }))),
  ...TOOL_ITEMS.map((item) => ({ type: 'item.updated', item: { type: item } })),
];

const parse = (line: unknown): readonly ProviderEvent[] => PROVIDER.parseStreamLine(JSON.stringify(line));
const reported = (events: readonly ProviderEvent[]): boolean => events.some(({ kind }) => kind === 'warning');
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): boolean => typeof value === 'string';
const isFilled = (value: unknown): boolean => isObject(value) && Object.keys(value).length > 0;
const FIELD_TYPES = { thread_id: isText, item: isFilled, usage: isFilled, error: isFilled, message: isText };

const mayBeQuiet = (line: Record<string, unknown>): boolean => {
  if (!FIELDS.every((field) => (line[field] ?? null) === null || FIELD_TYPES[field](line[field]))) return false;
  if (line.type === 'turn.started') return true;
  return line.type === 'item.completed' && isObject(line.item) && QUIET_ITEMS.includes(String(line.item.type));
};

const anyText = fc.string({ unit: 'binary' });
const tokens = fc.maxSafeNat();
const shapedObjects = fc.record(
  { type: fc.constantFrom(...TYPES), ...Object.fromEntries(FIELDS.map((field) => [field, fc.jsonValue({ maxDepth: 2 })])) },
  { requiredKeys: ['type'] },
);

describe('Codex', () => {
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

  it('negative token counts are reported, not counted', () => {
    fc.assert(
      fc.property(fc.integer({ min: Number.MIN_SAFE_INTEGER, max: -1 }), (value) => {
        const events = parse({ type: 'turn.completed', usage: { input_tokens: value, cached_input_tokens: 50, output_tokens: 20 } });
        expect(reported(events)).toBe(true);
        expect(events).toHaveLength(1);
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
      fc.property(fc.constantFrom(...QUIET_LINES), fc.constantFrom(...FIELDS), fc.maxSafeInteger(), (line, field, value) => {
        expect(reported(parse({ ...line, [field]: value }))).toBe(true);
      }),
    );
  });

  it('every tool item is a call and then a result', () => {
    fc.assert(
      fc.property(fc.constantFrom(...TOOL_ITEMS), (item) => {
        expect(parse({ type: 'item.started', item: { type: item } })).toEqual([{ kind: 'tool_call', name: item, running: true }]);
        expect(parse({ type: 'item.completed', item: { type: item } })).toEqual([{ kind: 'tool_result', count: 1 }]);
      }),
    );
  });

  it('a new item type is reported', () => {
    fc.assert(
      fc.property(fc.constantFrom(...ITEM_EVENTS), anyText, (type, name) => {
        expect(reported(parse({ type, item: { type: `future:${name}` } }))).toBe(true);
      }),
    );
  });

  it('token counts keep their values', () => {
    fc.assert(
      fc.property(tokens, tokens, tokens, tokens, (read, written, cached, write) => {
        const usage = { input_tokens: read, output_tokens: written, cached_input_tokens: cached, cache_write_input_tokens: write };
        const counts = { input_tokens: read, output_tokens: written, cache_read_tokens: cached, cache_write_tokens: write };
        expect(parse({ type: 'turn.completed', usage })).toEqual([
          { kind: 'token_usage', model: null, counts, total_of: '' },
          { kind: 'completed' },
        ]);
      }),
    );
  });

  it('a reconnect is reported and does not end the turn', () => {
    fc.assert(
      fc.property(anyText, (progress) => {
        const message = `Reconnecting... ${progress}`;
        const events = parse({ type: 'error', message });
        expect(reported(events)).toBe(true);
        expect(events.at(-1)).toEqual({ kind: 'reconnecting', message });
      }),
    );
  });

  it('a failure without a failed turn keeps its message', () => {
    const failure = fc.oneof(
      anyText.filter((text) => !text.startsWith('Reconnecting... ')),
      anyText.map((text) => `Gave up. Reconnecting... ${text}`),
    );
    fc.assert(
      fc.property(failure, (message) => {
        expect(parse({ type: 'error', message })).toEqual([{ kind: 'error', message }]);
      }),
    );
  });
});
