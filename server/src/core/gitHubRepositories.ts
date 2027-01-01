import { type GitHubRepository, RemoteError } from './pullRequests.ts';

const GITHUB_REMOTE =
  /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?\n?$/;

export const repositoryUrl = ({ owner, name }: GitHubRepository): string => `https://github.com/${owner}/${name}.git`;

export function gitHubRepository(remote: string | null): GitHubRepository | null {
  const [, owner, name] = GITHUB_REMOTE.exec(remote ?? '') ?? [];
  return owner === undefined || name === undefined ? null : { owner, name };
}

export function repositoryOfRemote(remote: string | null): GitHubRepository {
  const found = gitHubRepository(remote);
  if (found === null) throw new RemoteError('no_github', 'The project has no address on GitHub');
  return found;
}

export function repositoryOf(pullRequestUrl: string): GitHubRepository {
  const found = gitHubRepository(pullRequestUrl.slice(0, Math.max(pullRequestUrl.lastIndexOf('/pull/'), 0)));
  if (found === null) throw new RemoteError('no_github', `${pullRequestUrl} is not on GitHub`);
  return found;
}
