import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { components } from './messages.ts';

type Schemas = components['schemas'];
export type Methods = Schemas['Methods'];
type MethodWithLines = { [M in keyof Methods]: Methods[M] extends { line: unknown } ? M : never }[keyof Methods];
export type FromExecutor = Schemas['FromExecutor'];

interface MessageSchema {
  $defs: {
    Methods: {
      properties: Record<keyof Methods, { properties: { result: { $ref: string } } }> &
        Record<MethodWithLines, { properties: { line: { $ref: string } } }>;
    };
  };
}

const { $defs } = JSON.parse(readFileSync(path.join(import.meta.dirname, 'messages.schema.json'), 'utf8')) as MessageSchema;
const checks = new Map<string, z.ZodType>();

export function messageCheck($ref: string, definitions: object = $defs): z.ZodType {
  return z.fromJSONSchema({ $ref, $defs: definitions as Record<string, z.core.JSONSchema.JSONSchema> });
}

function checkMessage($ref: string, value: unknown): unknown {
  const check = checks.get($ref) ?? messageCheck($ref);
  checks.set($ref, check);
  return check.parse(value);
}

export function readMessage(line: string): FromExecutor {
  return checkMessage('#/$defs/FromExecutor', JSON.parse(line)) as FromExecutor;
}

export function readResult<M extends keyof Methods>(method: M, result: unknown): Methods[M]['result'] {
  return checkMessage($defs.Methods.properties[method].properties.result.$ref, result) as Methods[M]['result'];
}

export function readLine<M extends MethodWithLines>(method: M, line: string): Methods[M]['line'] {
  return checkMessage($defs.Methods.properties[method].properties.line.$ref, JSON.parse(line)) as Methods[M]['line'];
}
