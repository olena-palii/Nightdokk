import type { ProviderEvent, ProviderPort } from '../../core/providers.ts';
import { commandOf, numberIn, type Work } from './pretendAgent.ts';

export const DONE = 'The pretend agent is done';

export const promptOf = (work: Work): string => JSON.stringify({ ...work, lastWords: DONE });

function workIn(prompt: string): Work {
  const found = /\{"lines".*\}/.exec(prompt)?.[0];
  if (found === undefined) throw new Error('The prompt names no work for the pretend agent');
  return JSON.parse(found) as Work;
}

export const trialProvider: ProviderPort = {
  apiHosts: new Set(),
  aiHost: 'pretend.invalid',
  buildCommand: (prompt) => commandOf(workIn(prompt)),
  limitQuestion: () => null,
  parseStreamLine: (line): readonly ProviderEvent[] => {
    if (line.trim() === DONE) return [{ kind: 'completed' }];
    return numberIn(line) === 1 ? [{ kind: 'session_id', session_id: 'pretend' }] : [];
  },
};
