import { distinctBy } from './distinct.ts';
import type { FoundSecret } from './executor.ts';

const ADVICE =
  'Take each secret out of the commit that added it, and read it from the environment instead. ' +
  'If it is only an example or a test value, build it from parts or use one that does not look ' +
  'real. A comment that tells the search to skip a line does not count here.';

export function secretsReport(found: Iterable<FoundSecret>, limit: number): string {
  const shown = distinctBy(found, ({ rule, where }) => [rule, where]).slice(0, limit);
  return [...shown.map(({ rule, where }) => `A secret (${rule}) in ${where}`), '', ADVICE].join('\n');
}
