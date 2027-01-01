import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { components } from './messages.ts';

type Schemas = components['schemas'];
export type Methods = Schemas['Methods'];
export type FromExecutor = Schemas['FromExecutor'];

interface MessageSchema {
  $defs: { Methods: { properties: Record<keyof Methods, { properties: { result: { $ref: string } } }> } };
}

const { $defs } = JSON.parse(readFileSync(path.join(import.meta.dirname, 'messages.schema.json'), 'utf8')) as MessageSchema;
const checks = new Map<string, z.ZodType>();

function check($ref: string, value: unknown): unknown {
  let found = checks.get($ref);
  if (found === undefined) {
    found = z.fromJSONSchema({ $ref, $defs });
    checks.set($ref, found);
  }
  return found.parse(value);
}

export function readMessage(line: string): FromExecutor {
  return check('#/$defs/FromExecutor', JSON.parse(line)) as FromExecutor;
}

export function readResult<M extends keyof Methods>(method: M, result: unknown): Methods[M]['result'] {
  return check($defs.Methods.properties[method].properties.result.$ref, result) as Methods[M]['result'];
}
