import type { BackgroundJob } from '../app/background.ts';
import type { RunPullRequestsPort, RunSources } from '../app/runs.ts';
import { noPullRequests } from '../features/pull-requests/pullRequests.ts';
import { noCopies } from '../features/run-copies/runCopies.ts';
import type { SessionNeeds } from './sessions.ts';

interface JoinedGitHub extends Pick<SessionNeeds, 'projectPlaceOf'> {
  readonly pullRequests: RunPullRequestsPort;
  readonly sources: RunSources;
  readonly jobs: readonly BackgroundJob[];
}

export function joinGitHub(): JoinedGitHub {
  return {
    pullRequests: noPullRequests,
    sources: noCopies,
    projectPlaceOf: ({ project_id }) => ({ id: project_id, folder: 'owner' }),
    jobs: [],
  };
}
