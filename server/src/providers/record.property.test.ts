import { execFileSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { recordedLine, recording } from './record.ts';

const SECRET = 'Secret-7';

const secret = fc.string({ unit: 'binary' }).map((text) => `${text}${SECRET}`);
const KEYS = [
  'type',
  'subtype',
  'name',
  'input',
  'content',
  'message',
  'result',
  'errors',
  'modelUsage',
  'session_id',
  'canonicalModel',
  'status',
  'tool_use_result',
  'cwd',
] as const;
const { tree } = fc.letrec<{ tree: unknown }>((tie) => ({
  tree: fc.oneof(
    { depthSize: 'small' },
    secret,
    fc.integer(),
    fc.boolean(),
    fc.array(tie('tree'), { maxLength: 3 }),
    fc.dictionary(fc.oneof(fc.constantFrom(...KEYS), secret), tie('tree'), { maxKeys: 4 }),
    fc.record({ type: fc.constantFrom('tool_use', 'tool_result', 'text'), name: tie('tree'), content: tie('tree') }),
  ),
}));

describe('the recorder', () => {
  it('keeps no text of a line', () => {
    fc.assert(
      fc.property(tree, (value) => {
        expect(recordedLine(JSON.stringify(value))).not.toContain(SECRET);
      }),
    );
  });

  it('keeps no text of a line that is not JSON', () => {
    fc.assert(
      fc.property(secret, (text) => {
        expect(recordedLine(`!${text}`)).toBe('a line that is not JSON');
      }),
    );
  });

  it('gives the same line again', () => {
    fc.assert(
      fc.property(tree, (value) => {
        const once = recordedLine(JSON.stringify(value));
        expect(recordedLine(once)).toBe(once);
      }),
    );
  });

  it('keeps the words that tell why Claude failed, and nothing after them', () => {
    const line = { type: 'result', result: `Not logged in · ${SECRET}`, errors: [`API: 529 Overloaded ${SECRET}`, ''] };
    expect(JSON.parse(recordedLine(JSON.stringify(line)))).toEqual({
      type: 'result',
      result: 'Not logged in',
      errors: ['529 Overloaded', ''],
    });
  });

  it('keeps tool names and model names, and hides what a tool was given', () => {
    const content = [{ type: 'tool_use', name: 'Read', input: { file_path: '/home/me', limit: 42 } }];
    const line = { type: 'assistant', message: { content }, modelUsage: { 'claude-haiku-5-5': { inputTokens: 12 } } };
    expect(JSON.parse(recordedLine(JSON.stringify(line)))).toEqual({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Read', input: { key_0: 'text', key_1: 0 } }] },
      modelUsage: { 'claude-haiku-5-5': { inputTokens: 12 } },
    });
  });

  it('drops blank lines of a log', () => {
    expect(recording('{"type":"user"}\n\n  \n{"type":"user"}')).toBe('{"type":"user"}\n{"type":"user"}\n');
  });

  it('runs as a command that reads a log and prints the recording', () => {
    const command = path.join(import.meta.dirname, 'record.ts');
    const printed = execFileSync(process.execPath, [command], { input: `{"type":"x","cwd":"${SECRET}"}\n` });
    expect(printed.toString()).toBe('{"type":"x","cwd":"text"}\n');
  });
});
