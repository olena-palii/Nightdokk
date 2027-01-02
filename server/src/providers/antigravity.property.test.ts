import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ProviderEvent } from '../core/providers.ts';
import { AntigravityProvider } from './antigravity.ts';

const PROVIDER = new AntigravityProvider('/opt/bin/agy');
const FIELDS = ['conversation_id', 'step_update', 'result'] as const;
const QUIET_STEPS = ['user_input', 'agent_response', 'system_message', 'unknown'];
const TOOL_STEPS = ['tool', 'subagent'];
const STATES = ['ACTIVE', 'DONE', 'ERROR'];
const USAGE_FIELDS = ['input_tokens', 'output_tokens', 'cache_read_tokens'] as const;

const parse = (line: unknown): readonly ProviderEvent[] => PROVIDER.parseStreamLine(JSON.stringify(line));
const parseStep = (step: object): readonly ProviderEvent[] => parse({ event: 'step_update', step_update: step });
const reported = (events: readonly ProviderEvent[]): boolean => events.some(({ kind }) => kind === 'warning');
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const mayBeQuiet = ({ event, step_update: step }: Record<string, unknown>): boolean =>
  event === 'step_update' && isObject(step) && QUIET_STEPS.includes(String(step.step_type)) && STATES.includes(String(step.state));

const anyText = fc.string({ unit: 'binary' });
const someText = fc.string({ unit: 'binary', minLength: 1 });
const tokens = fc.maxSafeNat();
const shapedObjects = fc.record(
  {
    event: fc.constantFrom('init', 'step_update', 'result'),
    ...Object.fromEntries(FIELDS.map((field) => [field, fc.jsonValue({ maxDepth: 2 })])),
  },
  { requiredKeys: ['event'] },
);

describe('Antigravity', () => {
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
        expect(reported(parse({ event: `future:${name}` }))).toBe(true);
      }),
    );
  });

  it('prompt is never read as an option', () => {
    fc.assert(
      fc.property(anyText, fc.option(anyText), (prompt, resume) => {
        const command = PROVIDER.buildCommand(prompt, resume, 'autonomous');
        expect(command.at(-1)).toBe(`--print=${prompt}`);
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

  it('a quiet step with a broken state is reported', () => {
    fc.assert(
      fc.property(fc.constantFrom(...QUIET_STEPS), fc.constantFrom(undefined, null, 1, 'FUTURE'), (step_type, state) => {
        expect(reported(parseStep({ step_type, state }))).toBe(true);
      }),
    );
  });

  it('a broken field is reported on a quiet line', () => {
    fc.assert(
      fc.property(fc.constantFrom(...QUIET_STEPS), fc.constantFrom(...FIELDS), fc.maxSafeInteger(), (step_type, field, value) => {
        const line = { event: 'step_update', step_update: { step_type, state: 'DONE' }, [field]: value };
        expect(reported(parse(line))).toBe(true);
      }),
    );
  });

  it('every tool step is a call and then a result', () => {
    const stepType = fc.oneof(fc.constantFrom(...TOOL_STEPS, ...QUIET_STEPS), anyText);
    fc.assert(
      fc.property(stepType, fc.constantFrom(...STATES), anyText, (step_type, state, tool) => {
        const events = parseStep({ step_type, state, tool_name: tool });
        const result = { kind: 'tool_result', count: 1 };
        if (TOOL_STEPS.includes(step_type)) {
          expect(events).toEqual([state === 'ACTIVE' ? { kind: 'tool_call', name: tool, running: true } : result]);
        } else if (QUIET_STEPS.includes(step_type)) expect(events).toEqual([]);
        else expect(reported(events)).toBe(true);
      }),
    );
  });

  it('a tool step without a name is reported', () => {
    fc.assert(
      fc.property(fc.constantFrom(...TOOL_STEPS), fc.constantFrom(...STATES), (step_type, state) => {
        expect(reported(parseStep({ step_type, state }))).toBe(true);
      }),
    );
  });

  it('negative token counts are reported, not counted', () => {
    fc.assert(
      fc.property(fc.constantFrom(...USAGE_FIELDS), fc.integer({ min: Number.MIN_SAFE_INTEGER, max: -1 }), (field, value) => {
        const usage = { input_tokens: 1, output_tokens: 1, cache_read_tokens: 1, [field]: value };
        const events = parse({ event: 'result', result: { status: 'SUCCESS', usage } });
        expect(reported(events)).toBe(true);
        expect(events).toHaveLength(1);
      }),
    );
  });

  it('token usage names the chosen model', () => {
    const usage = { input_tokens: 1, output_tokens: 2, cache_read_tokens: 3 };
    const line = JSON.stringify({ event: 'result', result: { status: 'SUCCESS', usage } });
    fc.assert(
      fc.property(someText, (model) => {
        const counts = { ...usage, cache_write_tokens: 0 };
        expect(new AntigravityProvider('agy', model).parseStreamLine(line)[0]).toEqual({
          kind: 'token_usage',
          model,
          counts,
          total_of: '',
        });
      }),
    );
  });

  it('result keeps token counts and ends one way', () => {
    fc.assert(
      fc.property(fc.tuple(tokens, tokens, tokens), fc.boolean(), someText, ([read, written, cached], hasFailed, error) => {
        const usage = { input_tokens: read, output_tokens: written, cache_read_tokens: cached };
        expect(parse({ event: 'result', result: { status: hasFailed ? 'ERROR' : 'SUCCESS', error, usage } })).toEqual([
          { kind: 'token_usage', model: null, counts: { ...usage, cache_write_tokens: 0 }, total_of: '' },
          hasFailed ? { kind: 'error', message: error } : { kind: 'completed' },
        ]);
      }),
    );
  });
});
