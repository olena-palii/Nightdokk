import type { RunPullRequestsPort, RunSources } from '../app/runs.ts';

export const noPullRequests: RunPullRequestsPort = {
  facts: () => Promise.resolve(null),
  remarks: () => Promise.resolve([]),
  add: (runId, commit) => {
    throw new Error(`Run ${runId} has no pull request, so ${commit} cannot be published`);
  },
  sentBack: () => undefined,
  stopMerge: () => undefined,
};

export const noCopies: RunSources = { folderOf: () => Promise.resolve('owner') };
