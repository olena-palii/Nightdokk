export const pullRequestUrl = (projectId: string, pullRequest: number) =>
  `https://github.com/nightdokk-demo/${projectId}/pull/${String(pullRequest)}`;
