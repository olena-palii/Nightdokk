import { isDeepStrictEqual } from 'node:util';
import { RepeatedLooks } from '../../app/repeatedLooks.ts';
import type { CheckLogs } from '../../app/runs.ts';
import { VcsError } from '../../core/errors.ts';
import type { Executor, Executors } from '../../core/executor.ts';
import { repositoryOf, repositoryUrl } from '../../core/gitHubRepositories.ts';
import type { Log } from '../../core/log.ts';
import type { ClockPort } from '../../core/providers.ts';
import { failedLog, judge, judgeWait } from '../../core/pullRequestChecks.ts';
import { type GitHubRepository, type PullRequestReading, RemoteError } from '../../core/pullRequests.ts';
import { later, type Time } from '../../core/time.ts';
import type { Published } from './models.ts';
import type { SqliteRequestChecksRepository } from './repository.ts';

const READ_WAITING_MS = 30_000;
const READ_AGAIN_MS = 5 * 60_000;

export interface RequestCheckParts {
  readonly repository: SqliteRequestChecksRepository;
  readonly executors: Executors;
  readonly logs: CheckLogs;
  readonly clock: ClockPort;
  readonly log: Log;
}

interface Target {
  readonly published: Published;
  readonly executor: Executor;
  readonly remote: GitHubRepository;
  readonly stopped: AbortSignal;
}

function nextRead({ waiting_since, judgement, read_at, recheck, fixes_conflict }: Published): Time {
  if (read_at === null || judgement === null || recheck !== null) return waiting_since;
  if (fixes_conflict && judgement.conflict) return waiting_since;
  return later(read_at, judgement.verdict === 'waiting' ? READ_WAITING_MS : READ_AGAIN_MS);
}

export class RequestChecks {
  readonly #parts: RequestCheckParts;
  readonly looks: RepeatedLooks<Published>;

  constructor(parts: RequestCheckParts) {
    this.#parts = parts;
    const looked = {
      what: 'the checks of the pull requests',
      listed: () => parts.repository.published(),
      keyOf: ({ run }: Published) => run,
      isDue: (each: Published, now: Time) => nextRead(each) <= now,
      look: (each: Published, stopped: AbortSignal) => this.#look(each, stopped),
    };
    this.looks = new RepeatedLooks(looked, parts.clock, parts.log);
  }

  async #look(published: Published, stopped: AbortSignal): Promise<void> {
    const { repository, executors, clock, log } = this.#parts;
    const now = clock.now();
    try {
      const target = { published, executor: executors.of(published.node), remote: repositoryOf(published.url), stopped };
      await (published.recheck === null ? this.#judge(target) : this.#checkAgain(target));
    } catch (error) {
      if (stopped.aborted) return;
      this.looks.tryAgainLater(published, now);
      if (error instanceof RemoteError || error instanceof VcsError) repository.saveProblem(published, error);
      else log.error(`The checks of run ${published.run} were not read`, error);
    }
  }

  async #judge(target: Target): Promise<void> {
    const { published, executor, remote, stopped } = target;
    const { repository, clock } = this.#parts;
    const reading = await executor.github.read(remote, published.number, stopped);
    const now = clock.now();
    const wait = { commit: published.commit, since: published.waiting_since, judgement: published.judgement };
    const { judgement, since } = judgeWait(reading, wait, now);
    if (judgement.verdict === 'broken' && !published.was_rerun) {
      repository.wantRecheck(published);
      return;
    }
    if (judgement.conflict) {
      const copy = { project: published.project, url: repositoryUrl(remote), base: published.base };
      await executor.remoteGit.refreshCopy(copy, stopped);
      repository.saveBaseFetched(published);
    }
    if (judgement.verdict === 'failed' && !isDeepStrictEqual(judgement, published.judgement)) await this.#saveLog(target, reading);
    repository.saveJudgement(published, { judgement, since, at: now });
  }

  async #checkAgain({ published, executor: { github }, remote, stopped }: Target): Promise<void> {
    const { repository, clock } = this.#parts;
    const { number, commit, waiting_since: since } = published;
    const reading = await github.read(remote, number, stopped);
    const isOwnClose = published.recheck === 'reopening' && reading.state === 'closed';
    if (reading.state !== 'open' && !isOwnClose) {
      repository.saveJudgement(published, { judgement: judge(reading, commit, 0), since, at: clock.now() });
      return;
    }
    if (isOwnClose || !(await github.rerun(remote, commit, stopped))) {
      if (!isOwnClose) {
        if (!repository.saveReopening(published)) return;
        await github.close(remote, number, stopped);
      }
      await github.reopen(remote, number, stopped);
    }
    repository.saveStartedAgain(published, clock.now());
  }

  async #saveLog({ published, executor, remote, stopped }: Target, reading: PullRequestReading): Promise<void> {
    const failed = [];
    for (const check of reading.checks.filter(({ outcome }) => outcome === 'failed')) {
      failed.push({ check, log: await executor.github.log(remote, check.url ?? '', stopped) });
    }
    await this.#parts.logs.write(published.run, published.commit, [failedLog(failed)]);
  }
}
