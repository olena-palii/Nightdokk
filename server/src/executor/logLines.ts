import type { ContainerPort } from '../core/executor.ts';
import type { Ask } from './ask.ts';
import { linesOf } from './lineStream.ts';

export const readLines =
  (ask: Ask): ContainerPort['readLines'] =>
  ({ container, after, follow, max_bytes }, signal) =>
    linesOf((options) => ask('container.read_lines', { container, after, follow, max_bytes }, options), signal);
