import type { SecretSearchPort } from '../core/executor.ts';
import type { Ask } from './ask.ts';

export const secretSearch = (ask: Ask): SecretSearchPort => ({
  isReady: async () => (await ask('secrets.check', {})).available,
  findInBranch: ({ project, workspace, branch, limit }) => ask('secrets.find_in_branch', { project, workspace, branch, limit }),
  findInTexts: async (texts) => {
    const sent = texts.map(({ where, text, path }) => ({ where, text: text.toWellFormed(), path }));
    return (await ask('secrets.find_in_texts', { texts: sent })).secrets;
  },
});
