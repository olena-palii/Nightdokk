import fc from 'fast-check';
import { expect, it } from 'vitest';
import { gitHubRepository, repositoryOf, repositoryOfRemote, repositoryUrl } from './gitHubRepositories.ts';

const owners = fc.string({ unit: fc.constantFrom(...Array.from('aZ09-')), minLength: 1, maxLength: 9 });
const names = fc
  .string({ unit: fc.constantFrom(...Array.from('aZ09._-')), minLength: 1, maxLength: 9 })
  .filter((name) => !name.endsWith('.git'));
const starts = fc.constantFrom('https://github.com/', 'https://me:token@github.com/', 'git@github.com:', 'ssh://git@github.com/');

it('every way to write an address on github names the same repository', () => {
  fc.assert(
    fc.property(starts, owners, names, fc.constantFrom('', '.git', '/', '.git/', '\n'), (start, owner, name, end) => {
      const repository = { owner, name };
      expect(gitHubRepository(`${start}${owner}/${name}${end}`)).toEqual(repository);
      expect(repositoryOfRemote(repositoryUrl(repository))).toEqual(repository);
      expect(repositoryOf(`https://github.com/${owner}/${name}/pull/7`)).toEqual(repository);
    }),
  );
});

it('other addresses are not on github', () => {
  const others = ['', 'https://gitlab.com/a/b', 'https://github.com/a', 'https://github.com/a/b/c', 'https://x.github.com/a/b', '/srv/a/b'];
  for (const other of others) {
    expect(gitHubRepository(other), other).toBeNull();
    expect(() => repositoryOfRemote(other)).toThrow(
      expect.objectContaining({ problem: 'no_github', message: 'The project has no address on GitHub' }),
    );
    expect(() => repositoryOf(`${other}/pull/7`)).toThrow(
      expect.objectContaining({ problem: 'no_github', message: `${other}/pull/7 is not on GitHub` }),
    );
  }
  expect(gitHubRepository(null)).toBeNull();
  expect(() => repositoryOf('https://github.com/a/b')).toThrow('is not on GitHub');
});
