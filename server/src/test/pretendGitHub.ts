import type { GitHubPort, RemoteGitPort } from '../core/executor.ts';
import {
  type CheckOutcome,
  type Conversation,
  type GitHubRepository,
  type NewAnswer,
  type NewPullRequest,
  type PullRequest,
  type PullRequestReading,
  type PullRequestState,
  RemoteError,
  type RemoteProblem,
  type Said,
} from '../core/pullRequests.ts';
import { NOW } from './samples.ts';

const ADDRESS = 'https://github.com/someone/project';

function refuseAfterStop(signal: AbortSignal | undefined): void {
  if (signal?.aborted !== false) throw new RemoteError('unreachable', 'Nightdokk is stopping');
}

export class PretendGitHub implements GitHubPort {
  readonly requests = new Map<string, PullRequest[]>();
  readonly texts: NewPullRequest[] = [];
  readonly logs = new Map<string, string>();
  readonly merges: { commit: string; title: string }[] = [];
  before: (call: string) => void = () => undefined;
  after: (call: string) => void = () => undefined;
  canRerun = true;
  reads = 0;
  readonly reruns: string[] = [];
  conversations: Conversation[] = [];
  readonly answers: NewAnswer[] = [];
  now = () => NOW;
  reading: PullRequestReading = {
    state: 'open',
    head: 'a'.repeat(40),
    has_conflict: null,
    checks: [],
    all_listed: true,
    required: [],
    title: 'A title',
    merged_as: null,
  };

  failsAt(problem: RemoteProblem, ...calls: readonly string[]): void {
    this.before = (call) => {
      if (calls.includes(call)) throw new RemoteError(problem, `${call} did not work`);
    };
  }

  losesAnswerOnce(call: string): void {
    let isLost = false;
    this.after = (done) => {
      if (done !== call || isLost) return;
      isLost = true;
      throw new RemoteError('unreachable', `the answer to ${call} was lost`);
    };
  }

  works(): void {
    this.before = () => undefined;
    this.after = () => undefined;
  }

  checks(...outcomes: readonly CheckOutcome[]): void {
    const checks = outcomes.map((outcome, index) => ({ name: `check ${String(index)}`, outcome, url: null, may_be_required: true }));
    this.reading = { ...this.reading, has_conflict: false, checks };
  }

  states(): PullRequestState[] {
    return this.#made().map(({ state }) => state);
  }

  #change(number: number, state: 'open' | 'closed'): PullRequest {
    const isMerged = this.#made().some((each) => each.number === number && each.state === 'merged');
    return this.end(number, isMerged ? 'merged' : state);
  }

  end(number: number, state: PullRequestState): PullRequest {
    for (const made of this.requests.values()) {
      const index = made.findIndex((each) => each.number === number);
      const found = made[index];
      if (found !== undefined) return (made[index] = { ...found, state });
    }
    throw new Error(`There is no pull request ${String(number)}`);
  }

  read(repository: GitHubRepository, number: number): Promise<PullRequestReading> {
    this.reads += 1;
    return this.#does('read', repository, () => {
      const state = this.#made().find((each) => each.number === number)?.state;
      if (state === undefined) throw new Error(`There is no pull request ${String(number)}`);
      return { ...this.reading, state };
    });
  }

  find(repository: GitHubRepository, branch: string): Promise<PullRequest | null> {
    return this.#does('find', repository, () => {
      const made = this.requests.get(branch) ?? [];
      return made.find(({ state }) => state === 'open') ?? made.at(-1) ?? null;
    });
  }

  open(repository: GitHubRepository, wanted: NewPullRequest): Promise<PullRequest> {
    return this.#does('open', repository, () => {
      const made = this.requests.get(wanted.branch) ?? [];
      if (made.some(({ state }) => state === 'open')) throw new RemoteError('refused', 'A pull request already exists');
      const number = 7 + this.#made().length;
      const opened: PullRequest = { number, url: `${ADDRESS}/pull/${String(number)}`, state: 'open' };
      this.requests.set(wanted.branch, [...made, opened]);
      this.texts.push(wanted);
      return opened;
    });
  }

  close(repository: GitHubRepository, number: number): Promise<PullRequest> {
    return this.#does('close', repository, () => this.#change(number, 'closed'));
  }

  reopen(repository: GitHubRepository, number: number): Promise<PullRequest> {
    return this.#does('reopen', repository, () => this.#change(number, 'open'));
  }

  merge(repository: GitHubRepository, { number, commit, title }: { number: number; commit: string; title: string }): Promise<string> {
    return this.#does('merge', repository, () => {
      if (commit !== this.reading.head) throw new Error('GitHub merges only the commit it was asked for');
      this.end(number, 'merged');
      this.merges.push({ commit, title });
      return 'f'.repeat(40);
    });
  }

  rerun(repository: GitHubRepository, commit: string): Promise<boolean> {
    return this.#does('rerun', repository, () => {
      this.reruns.push(commit);
      return this.canRerun;
    });
  }

  log(repository: GitHubRepository, url: string): Promise<string> {
    return this.#does('log', repository, () => this.logs.get(url) ?? '');
  }

  write(body: string, thread: string | null = 'T1', how: Partial<Said> = {}): void {
    const id = `C${String(this.conversations.flatMap(({ said }) => said).length)}`;
    const said = { id, author: 'owner', body, at: this.now(), may_change: true, by_this_account: false, is_draft: false, ...how };
    const index = this.conversations.findIndex((each) => thread !== null && each.thread === thread);
    const found = this.conversations[index];
    if (found !== undefined) this.conversations[index] = { ...found, said: [...found.said, said] };
    else {
      const place = thread === null ? null : 'shared.txt:1';
      this.conversations.push({ url: `https://example.test/${id}`, said: [said], thread, resolved: false, place });
    }
  }

  markResolved(thread: string, resolved: boolean): void {
    this.conversations = this.conversations.map((each) => (each.thread === thread ? { ...each, resolved } : each));
  }

  async comments(repository: GitHubRepository, number: number, signal?: AbortSignal): Promise<Conversation[]> {
    refuseAfterStop(signal);
    return this.#does('comments', repository, () => {
      if (this.#made().every((each) => each.number !== number)) throw new Error(`There is no pull request ${String(number)}`);
      return [...this.conversations];
    });
  }

  async answer(repository: GitHubRepository, _: number, answer: NewAnswer, signal?: AbortSignal): Promise<void> {
    refuseAfterStop(signal);
    return this.#does('answer', repository, () => {
      this.answers.push(answer);
      const body = `${answer.text ?? 'No answer'}\n\n<!-- nightdokk-answers:${answer.comment} -->`;
      this.write(body, answer.thread, { by_this_account: true });
    });
  }

  async setResolved(thread: string, resolved: boolean, signal?: AbortSignal): Promise<void> {
    refuseAfterStop(signal);
    await this.#does('resolve', { owner: 'someone', name: 'project' }, () => this.markResolved(thread, resolved));
  }

  #made(): PullRequest[] {
    return [...this.requests.values()].flat();
  }

  async #does<T>(call: string, { owner, name }: GitHubRepository, work: () => T): Promise<T> {
    await Promise.resolve();
    if (`${owner}/${name}` !== 'someone/project') throw new Error(`${owner}/${name} is not the project`);
    this.before(call);
    const result = work();
    this.after(call);
    return result;
  }
}

type Push = Parameters<RemoteGitPort['push']>[0];

export class PretendRemoteGit implements RemoteGitPort {
  readonly branches = new Map<string, string>();
  readonly pushes: Push[] = [];
  readonly refreshed: unknown[] = [];
  readonly bundles: unknown[] = [];
  readonly asked: unknown[] = [];
  problem: RemoteProblem | null = null;
  hasForeignCommit = false;
  isNewer = true;
  knowsWork = true;
  before: () => void = () => undefined;
  whileAsked: () => void = () => undefined;

  async push(order: Push): Promise<boolean> {
    await Promise.resolve();
    this.before();
    if (this.problem !== null) throw new RemoteError(this.problem, 'the push did not work');
    if (this.hasForeignCommit) return false;
    this.branches.set(order.branch, order.commit);
    this.pushes.push(order);
    return true;
  }

  newSubjects(): Promise<string[]> {
    return Promise.resolve(['tidy up', 'feat(runs): open pull requests']);
  }

  hasWork(...asked: Parameters<RemoteGitPort['hasWork']>): Promise<boolean> {
    this.asked.push(asked);
    this.whileAsked();
    return Promise.resolve(this.knowsWork);
  }

  async refreshCopy(...[copy, stopped]: Parameters<RemoteGitPort['refreshCopy']>): Promise<void> {
    await Promise.resolve();
    this.refreshed.push(copy);
    this.whileAsked();
    stopped?.throwIfAborted();
  }

  writeNewestBase(order: Parameters<RemoteGitPort['writeNewestBase']>[0]): Promise<boolean> {
    this.bundles.push(order);
    return Promise.resolve(this.isNewer);
  }
}
