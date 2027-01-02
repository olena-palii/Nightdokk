import { NodeUnavailableError } from '../core/errors.ts';
import type { NodePort } from '../core/executor.ts';
import type { Ask } from './ask.ts';
import { linesOf } from './lines.ts';

async function unlessGone<T>(answer: Promise<T>, whenGone: T): Promise<T> {
  try {
    return await answer;
  } catch (error) {
    if (error instanceof NodeUnavailableError) return whenGone;
    throw error;
  }
}

export const nodeOf = (ask: Ask, askAlways: Ask): NodePort => ({
  isAvailable: async () => (await unlessGone(ask('node.check', {}), { available: false })).available,
  hasImage: async (image) => (await ask('node.has_image', { image })).found,
  isImageOld: async (image, label) => (await unlessGone(askAlways('node.image_is_old', { image, label }), { old: false })).old,
  checkFreeSpace: async () => (await ask('node.check_free_space', {})).free_bytes,
  workspaceProblem: async (provider, workspace) => (await askAlways('container.workspace_problem', { provider, workspace })).problem,
  askLimits: ({ hosts, command, input_lines, ...rest }, signal) => {
    const question = { ...rest, hosts: [...hosts], command: [...command], input_lines: [...input_lines] };
    return linesOf((options) => askAlways('limits.ask', question, options), signal);
  },
  signInMark: async (provider) => (await askAlways('node.read_sign_in_mark', { provider })).mark,
});
