import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { MAX_LOG_BYTES } from './sessions.ts';

const ANSWERS = path.join(import.meta.dirname, '../../../backend/src/nightdokk/executor/log_answers.py');

it('the first part of a line that the executor cuts is already over the limit of a session', () => {
  const [, megabytes] = /^_LONGEST_LINE = (\d+) \* 1024 \* 1024$/m.exec(readFileSync(ANSWERS, 'utf8')) ?? [];
  expect(MAX_LOG_BYTES).toBe(67_108_864);
  expect(Number(megabytes) * 1_048_576).toBeGreaterThan(MAX_LOG_BYTES);
});
