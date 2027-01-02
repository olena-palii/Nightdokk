import path from 'node:path';
import type { BackgroundJob } from '../app/background.ts';
import { CheckLogFiles } from '../app/checkLogs.ts';
import { readForbiddenPhrases } from '../app/forbiddenList.ts';
import type { RunPullRequestsPort, RunSources } from '../app/runs.ts';
import type { Database } from '../database/database.ts';
import { PullRequests } from '../features/pull-requests/pullRequests.ts';
import { SqlitePullRequestRepository } from '../features/pull-requests/repository.ts';
import { SqliteRequestChecksRepository } from '../features/request-checks/repository.ts';
import { RequestChecks } from '../features/request-checks/requestChecks.ts';
import { SqliteRequestCommentsRepository } from '../features/request-comments/repository.ts';
import { RequestComments } from '../features/request-comments/requestComments.ts';
import { SqliteRequestMergesRepository } from '../features/request-merges/repository.ts';
import { RequestMerges } from '../features/request-merges/requestMerges.ts';
import { SqliteRunCopyRepository } from '../features/run-copies/repository.ts';
import { RunCopies } from '../features/run-copies/runCopies.ts';
import type { SessionNeeds } from './sessions.ts';

interface GitHubNeeds extends Pick<SessionNeeds, 'executors' | 'clock' | 'environment' | 'data' | 'log'> {
  readonly database: Database;
}

interface GitHubJob extends BackgroundJob {
  tick(stopped: AbortSignal): Promise<void>;
}

interface JoinedGitHub extends Pick<SessionNeeds, 'projectPlaceOf'> {
  readonly pullRequests: RunPullRequestsPort;
  readonly sources: RunSources;
  readonly jobs: readonly GitHubJob[];
}

export function joinGitHub({ database, executors, clock, environment, data, log }: GitHubNeeds): JoinedGitHub {
  const shared = { executors, clock, log };
  const copiesOfRuns = new SqliteRunCopyRepository(database);
  const comments = new SqliteRequestCommentsRepository(database);
  const copies = new RunCopies({ ...shared, repository: copiesOfRuns });
  const pullRequests = new PullRequests({ ...shared, comments, repository: new SqlitePullRequestRepository(database) });
  const logs = new CheckLogFiles(path.join(data, 'check-logs'));
  const checks = new RequestChecks({ ...shared, logs, repository: new SqliteRequestChecksRepository(database) });
  const merges = new RequestMerges({ ...shared, repository: new SqliteRequestMergesRepository(database) });
  const reviews = new RequestComments({ ...shared, repository: comments, phrases: () => readForbiddenPhrases(environment) });
  return {
    pullRequests,
    sources: copies,
    projectPlaceOf: ({ project_id, orchestrator: step }) => ({
      id: project_id,
      folder: step !== null && copiesOfRuns.hasCopy(step.run_id) ? 'copy' : 'owner',
    }),
    jobs: [copies, pullRequests.looks, checks.looks, merges.looks, reviews.looks],
  };
}
