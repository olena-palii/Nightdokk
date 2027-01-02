import type { ContainerPort } from '../core/executor.ts';
import type { Ask } from './ask.ts';
import { linesOf } from './lineStream.ts';

export const readLines =
  (ask: Ask): ContainerPort['readLines'] =>
  ({ container, after, follow, max_bytes }, signal) =>
    linesOf(async (options) => {
      try {
        await ask('container.read_lines', { container, after, follow, max_bytes }, options);
      } catch (error) {
        if (!options.signal.aborted) throw error;
      }
    }, signal);
