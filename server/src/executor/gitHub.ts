import type { GitHubPort } from '../core/executor.ts';
import type { Conversation, GitHubRepository } from '../core/pullRequests.ts';
import { Time } from '../core/time.ts';
import type { Ask } from './ask.ts';
import { readLine } from './messageChecks.ts';

const named = ({ owner, name }: GitHubRepository): GitHubRepository => ({ owner, name });

function conversationOf(line: string): Conversation {
  const { said, ...rest } = readLine('github.read_comments', line);
  return { ...rest, said: said.map((each) => ({ ...each, at: Time.parse(each.at) })) };
}

export const gitHub = (ask: Ask): GitHubPort => ({
  read: (repository, number, signal) => ask('github.read_pull_request', { repository: named(repository), number }, { signal }),
  find: async (repository, branch, signal) =>
    (await ask('github.find_pull_request', { repository: named(repository), branch }, { signal })).pull_request,
  open: (repository, { branch, base, title, body }, signal) =>
    ask('github.open_pull_request', { repository: named(repository), branch, base, title, body }, { signal }),
  close: (repository, number, signal) => ask('github.close_pull_request', { repository: named(repository), number }, { signal }),
  reopen: (repository, number, signal) => ask('github.reopen_pull_request', { repository: named(repository), number }, { signal }),
  merge: async (repository, { number, commit, title }, signal) =>
    (await ask('github.merge_pull_request', { repository: named(repository), number, commit, title }, { signal })).commit,
  rerun: async (repository, commit, signal) =>
    (await ask('github.rerun_checks', { repository: named(repository), commit }, { signal })).started,
  log: async (repository, url, signal) => {
    const lines: string[] = [];
    const onLine = (line: string): void => {
      lines.push(line);
    };
    await ask('github.read_check_log', { repository: named(repository), url }, { onLine, signal });
    return lines.join('\n');
  },
  comments: async (repository, number, signal) => {
    const found: Conversation[] = [];
    const onLine = (line: string): void => {
      found.push(conversationOf(line));
    };
    await ask('github.read_comments', { repository: named(repository), number }, { onLine, signal });
    return found;
  },
  answer: async (repository, number, { comment, thread, url, text: given }, signal) => {
    const text = given === null ? null : given.toWellFormed();
    await ask('github.answer_comment', { repository: named(repository), number, comment, thread, url, text }, { signal });
  },
  setResolved: async (thread, resolved, signal) => {
    await ask('github.set_resolved', { thread, resolved }, { signal });
  },
});
