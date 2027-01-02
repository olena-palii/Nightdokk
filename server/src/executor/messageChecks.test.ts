import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { messageCheck, readLine } from './messageChecks.ts';

interface Example {
  name: string;
  message: string;
  breaks: string[];
  value: unknown;
}

const EXAMPLES = JSON.parse(
  readFileSync(path.join(import.meta.dirname, '../../../backend/tests/fixtures/executor_messages.json'), 'utf8'),
) as Example[];

const SCHEMA = JSON.parse(readFileSync(path.join(import.meta.dirname, 'messages.schema.json'), 'utf8')) as {
  $defs: Record<string, object>;
};

const WITHOUT_A_RULE = new Set(['$ref', 'title', 'description', 'properties']);

function visit(schema: unknown, see: (part: Record<string, unknown>) => void): void {
  if (Array.isArray(schema)) for (const part of schema) visit(part, see);
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) return;
  const { properties = {}, ...rest } = schema as { properties?: object };
  for (const part of [...(Object.values(properties) as unknown[]), ...Object.values(rest)]) visit(part, see);
  see(schema as Record<string, unknown>);
}

function visitDefinitions(definitions: Record<string, object>, see: (part: Record<string, unknown>) => void): void {
  for (const definition of Object.values(definitions)) visit(definition, see);
}

function without(keywords: string[]): Record<string, object> {
  const definitions = structuredClone(SCHEMA.$defs);
  visitDefinitions(definitions, (part) => {
    for (const keyword of keywords) Reflect.deleteProperty(part, keyword);
  });
  return definitions;
}

const accepts = ({ message, value }: Example, definitions?: object) =>
  messageCheck(`#/$defs/${message}`, definitions).safeParse(value).success;

it.each(EXAMPLES)('answers the example as written: $name', (example) => {
  expect(accepts(example)).toBe(example.breaks.length === 0);
});

it.each(EXAMPLES.filter(({ breaks }) => breaks.length > 0))('accepts without the rule: $name', (example) => {
  expect(accepts(example, without(example.breaks))).toBe(true);
});

it('has an example that breaks each keyword of the schema', () => {
  const used = new Set<string>();
  visitDefinitions(SCHEMA.$defs, (part) => {
    for (const keyword of Object.keys(part)) if (!WITHOUT_A_RULE.has(keyword)) used.add(keyword);
  });
  const broken = new Set(EXAMPLES.flatMap(({ breaks }) => breaks));
  expect([...used].toSorted()).toEqual([...broken].toSorted());
});

function isUnderstood(part: Record<string, unknown>): boolean {
  const rules = Object.keys(part).filter((keyword) => keyword !== 'title' && keyword !== 'description');
  const alone = ['$ref', 'anyOf'].some((keyword) => rules.includes(keyword));
  if (alone) return rules.length === 1;
  return rules.includes('type') && (!rules.includes('enum') || rules.length === 2);
}

it('has each rule in a place where Zod reads it', () => {
  const places: string[] = [];
  visitDefinitions(SCHEMA.$defs, (part) => {
    if (!isUnderstood(part)) places.push(JSON.stringify(part));
  });
  expect(places).toEqual([]);
  expect(isUnderstood({ $ref: '#/$defs/Hello', maximum: 5 })).toBe(false);
});

it('reads a line as the message of its method', () => {
  const conversation = EXAMPLES.find(({ name }) => name === 'a conversation')?.value;
  expect(readLine('github.read_comments', JSON.stringify(conversation))).toEqual(conversation);
  expect(() => readLine('github.read_comments', '{"url": "a"}')).toThrow('said');
});
