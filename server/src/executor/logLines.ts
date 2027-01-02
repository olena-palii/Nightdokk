import type { ContainerPort } from '../core/executor.ts';
import type { Ask } from './ask.ts';
import { linesOf } from './lineStream.ts';

async function* withoutLateErrors(lines: AsyncGenerator<string, void, undefined>): AsyncGenerator<string, void, undefined> {
  try {
    for (let next = await lines.next(); next.done !== true; next = await lines.next()) yield next.value;
  } finally {
    await lines.return().catch(() => undefined);
  }
}

export const readLines =
  (ask: Ask): ContainerPort['readLines'] =>
  ({ container, after, follow, max_bytes }, signal) =>
    withoutLateErrors(linesOf((options) => ask('container.read_lines', { container, after, follow, max_bytes }, options), signal));
