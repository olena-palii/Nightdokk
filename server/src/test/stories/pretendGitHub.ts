import type { GitHubPort } from '../../core/executor.ts';
import {
  type Conversation,
  type GitHubRepository,
  type NewPullRequest,
  type PullRequest,
  type PullRequestReading,
  type PullRequestState,
  RemoteError,
  type Said,
} from '../../core/pullRequests.ts';
import type { ClockPort } from '../../core/providers.ts';
import type { PretendGit } from './pretendGit.ts';
import type { PretendRequests } from './pretendRequests.ts';
import type { PullRequestChange } from './story.ts';

const PAGE = 'https://github.com/someone/project';
const MERGE_COMMIT = 'f'.repeat(40);

interface Request {
  readonly number: number;
  readonly wanted: NewPullRequest;
  state: PullRequestState;
  merged_as: string | null;
  checks: PullRequestReading['checks'];
  checked: string | null;
  logs: ReadonlyMap<string, string>;
  has_conflict: boolean | null;
  can_rerun: boolean;
  conversations: Conversation[];
}

type NewComment = Pick<Said, 'body' | 'may_change' | 'by_this_account' | 'is_draft'>;

const addressOf = (check: string): string => `${PAGE}/job/${check}`;
const shown = ({ number, state }: Request): PullRequest => ({ number, url: `${PAGE}/pull/${String(number)}`, state });

function requireProject({ owner, name }: GitHubRepository): void {
  if (`${owner}/${name}` !== 'someone/project') throw new Error(`${owner}/${name} is not the project of the story`);
}

export class PretendGitHub {
  readonly #requests: PretendRequests;
  readonly #git: PretendGit;
  readonly #clock: ClockPort;
  readonly #made: Request[] = [];
  #said = 0;

  constructor(requests: PretendRequests, git: PretendGit, clock: ClockPort) {
    this.#requests = requests;
    this.#git = git;
    this.#clock = clock;
  }

  change({ pull_request, ...change }: PullRequestChange): void {
    const request = this.#at(pull_request);
    request.logs = new Map([...request.logs, ...Object.entries(change.logs ?? {})]);
    request.has_conflict = change.has_conflict ?? request.has_conflict;
    request.can_rerun = change.can_rerun ?? request.can_rerun;
    if (change.checks !== undefined) this.#report(request, change.checks);
    if (change.comment !== undefined) this.#comment(request, change.comment);
    for (const [thread, state] of Object.entries(change.threads ?? {})) this.#changeThread(request, thread, state);
    request.state = change.becomes ?? request.state;
  }

  #report(request: Request, checks: NonNullable<PullRequestChange['checks']>): void {
    request.checked = this.#headOf(request);
    request.has_conflict ??= false;
    request.checks = Object.entries(checks).map(([name, outcome]) => ({ name, outcome, url: addressOf(name), may_be_required: true }));
  }

  #comment(request: Request, { says, thread, by, is_draft }: NonNullable<PullRequestChange['comment']>): void {
    const comment = { body: says, may_change: by !== 'stranger', by_this_account: false, is_draft: is_draft ?? false };
    this.#add(request, thread ?? null, comment);
  }

  #add(request: Request, thread: string | null, comment: NewComment): void {
    this.#said += 1;
    const id = `C${String(this.#said)}`;
    const said = { id, author: comment.may_change ? 'owner' : 'stranger', at: this.#clock.now(), ...comment };
    const index = request.conversations.findIndex((each) => thread !== null && each.thread === thread);
    const found = request.conversations[index];
    if (found !== undefined) request.conversations[index] = { ...found, said: [...found.said, said] };
    else {
      const place = thread === null ? null : 'shared.txt:1';
      request.conversations.push({ url: `${shown(request).url}#${id}`, said: [said], thread, resolved: false, place });
    }
  }

  #changeThread(request: Request, thread: string, state: 'open' | 'resolved' | 'deleted'): void {
    if (request.conversations.every((each) => each.thread !== thread)) throw new Error(`There is no thread ${thread}`);
    if (state !== 'deleted') this.#markResolved(thread, state === 'resolved');
    else request.conversations = request.conversations.filter((each) => each.thread !== thread);
  }

  #markResolved(thread: string, resolved: boolean): void {
    for (const request of this.#made) {
      request.conversations = request.conversations.map((each) => (each.thread === thread ? { ...each, resolved } : each));
    }
  }

  #at(number: number): Request {
    const found = this.#made.find((each) => each.number === number);
    if (found === undefined) throw new Error(`There is no pull request ${String(number)}`);
    return found;
  }

  #headOf({ wanted }: Request): string {
    return this.#git.pushed(wanted.branch);
  }

  #reading(request: Request): PullRequestReading {
    const head = this.#headOf(request);
    const { state, has_conflict, merged_as, wanted } = request;
    const checks = request.checked === head ? request.checks : [];
    return { state, head, has_conflict, checks, all_listed: true, required: [], title: wanted.title, merged_as };
  }

  #open(wanted: NewPullRequest): PullRequest {
    if (this.#made.some((each) => each.wanted.branch === wanted.branch && each.state === 'open')) {
      throw new RemoteError('refused', 'A pull request already exists');
    }
    const request: Request = {
      number: 7 + this.#made.length,
      wanted,
      state: 'open',
      merged_as: null,
      checks: [],
      checked: null,
      logs: new Map(),
      has_conflict: null,
      can_rerun: true,
      conversations: [],
    };
    this.#made.push(request);
    return shown(request);
  }

  #merge(number: number, commit: string): string {
    const request = this.#at(number);
    if (request.state !== 'open' || commit !== this.#headOf(request)) {
      throw new RemoteError('refused', 'GitHub merges only the newest commit');
    }
    request.state = 'merged';
    request.merged_as = MERGE_COMMIT;
    return MERGE_COMMIT;
  }

  #become(number: number, state: 'open' | 'closed'): PullRequest {
    const request = this.#at(number);
    if (request.state !== 'merged') request.state = state;
    return shown(request);
  }

  #find(branch: string): PullRequest | null {
    const made = this.#made.filter(({ wanted }) => wanted.branch === branch);
    const found = made.find(({ state }) => state === 'open') ?? made.at(-1);
    return found === undefined ? null : shown(found);
  }

  #log(url: string): string {
    const logs = this.#made.flatMap((each) => [...each.logs]);
    return logs.findLast(([name]) => addressOf(name) === url)?.[1] ?? '';
  }

  readonly port: GitHubPort = {
    read: (repository, number) => this.#look('read', repository, () => this.#reading(this.#at(number))),
    find: (repository, branch) => this.#look('find', repository, () => this.#find(branch)),
    log: (repository, url) => this.#look('log', repository, () => this.#log(url)),
    comments: (repository, number) => this.#look('comments', repository, () => [...this.#at(number).conversations]),
    open: async (repository, { branch, base, title, body }) => {
      requireProject(repository);
      const wanted = { branch, base, title, body };
      return this.#requests.askGitHub('open', wanted, () => this.#open(wanted));
    },
    close: async (repository, number) => {
      requireProject(repository);
      return this.#requests.askGitHub('close', number, () => this.#become(number, 'closed'));
    },
    reopen: async (repository, number) => {
      requireProject(repository);
      return this.#requests.askGitHub('reopen', number, () => this.#become(number, 'open'));
    },
    merge: async (repository, { number, commit, title }) => {
      requireProject(repository);
      return this.#requests.askGitHub('merge', { number, commit, title }, () => this.#merge(number, commit));
    },
    rerun: async (repository, commit) => {
      requireProject(repository);
      return this.#requests.askGitHub('rerun', commit, () => this.#made.some((each) => each.can_rerun && this.#headOf(each) === commit));
    },
    answer: async (repository, number, { comment, thread, url, text }) => {
      requireProject(repository);
      await this.#requests.askGitHub('answer', { comment, thread, url, text }, () => {
        const body = `${text ?? 'No answer'}\n\n<!-- nightdokk-answers:${comment} -->`;
        this.#add(this.#at(number), thread, { body, may_change: true, by_this_account: true, is_draft: false });
      });
    },
    setResolved: (thread, resolved) =>
      this.#requests.askGitHub('resolve', { thread, resolved }, () => this.#markResolved(thread, resolved)),
  };

  async #look<T>(name: 'read' | 'find' | 'log' | 'comments', repository: GitHubRepository, work: () => T): Promise<T> {
    requireProject(repository);
    return this.#requests.askGitHub(name, null, work);
  }
}
