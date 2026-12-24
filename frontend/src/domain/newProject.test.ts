import { describe, expect, it } from 'vitest';
import {
  configPath,
  folderProblem,
  hasProblems,
  keyProblem,
  newProjectProblems,
  projectPath,
  remoteProblem,
  suggestFolder,
  suggestKey,
} from './newProject';

describe('suggestFolder', () => {
  it.each([
    ['git@github.com:you/my-api.git', 'my-api'],
    ['https://github.com/you/my-api.git', 'my-api'],
    ['https://github.com/you/my-api', 'my-api'],
    ['https://github.com/you/my-api/', 'my-api'],
    ['ssh://git@gitlab.example.com:2222/team/my-api.git', 'my-api'],
    ['git@github.com:you/GrandCapital.git', 'grand-capital'],
    ['git@github.com:you/MyAPIServer.git', 'my-api-server'],
    ['git@github.com:you/my_api.v2.git', 'my-api-v2'],
    ['  git@github.com:you/my-api.git  ', 'my-api'],
    ['', ''],
  ])('suggests a folder for %j', (remote, folder) => expect(suggestFolder(remote)).toBe(folder));
});

describe('suggestKey', () => {
  it('takes the initials of each word', () => {
    expect(suggestKey('my-api', [])).toBe('MA');
    expect(suggestKey('grand-capital-web', [])).toBe('GCW');
  });

  it('takes two letters of a single word', () => expect(suggestKey('orbit', [])).toBe('OR'));

  it('uses at most five words and skips digits', () => {
    expect(suggestKey('a-b-c-d-e-f', [])).toBe('ABCDE');
    expect(suggestKey('api-2', [])).toBe('AP');
  });

  it('adds letters of the last word while the key is taken', () => {
    expect(suggestKey('my-api', ['MA'])).toBe('MAP');
    expect(suggestKey('my-api', ['MA', 'MAP'])).toBe('MAPI');
    expect(suggestKey('orbit', ['OR', 'ORB'])).toBe('ORBI');
  });

  it('suggests nothing without letters', () => {
    expect(suggestKey('', [])).toBe('');
    expect(suggestKey('2024', [])).toBe('');
  });
});

describe('remoteProblem', () => {
  it.each([
    'git@github.com:you/my-api.git',
    'https://github.com/you/my-api.git',
    'https://github.com/you/my-api',
    'ssh://git@gitlab.example.com:2222/team/my-api.git',
  ])('accepts %j', (remote) => expect(remoteProblem(remote)).toBeUndefined());

  it('asks for a remote when it is empty', () => expect(remoteProblem('  ')).toBe('Enter the git remote to clone.'));

  it.each(['github.com/you/my-api', 'http://github.com/you/my-api.git', 'https://github.com/', 'git@github.com', '~/Projects/my-api'])(
    'rejects %j',
    (remote) => expect(remoteProblem(remote)).toMatch(/^Use an HTTPS remote/),
  );
});

describe('folderProblem', () => {
  it('accepts lower case with dashes', () => {
    expect(folderProblem('my-api', [])).toBeUndefined();
    expect(folderProblem('api2', [])).toBeUndefined();
  });

  it('asks for a folder when it is empty', () => expect(folderProblem('', [])).toBe('Enter a folder name.'));

  it.each(['My-api', 'my_api', 'my api', '-my-api', 'my-api-', 'my--api', 'my/api'])('rejects %j', (folder) =>
    expect(folderProblem(folder, [])).toMatch(/^Use lower-case letters/),
  );

  it('rejects a folder another project has', () =>
    expect(folderProblem('nightdokk', ['nightdokk'])).toBe('projects/nightdokk is already a project.'));
});

describe('keyProblem', () => {
  it('accepts 2 to 5 upper-case letters', () => {
    expect(keyProblem('MA', [])).toBeUndefined();
    expect(keyProblem('ABCDE', [])).toBeUndefined();
  });

  it('asks for a key when it is empty', () => expect(keyProblem('', [])).toBe('Enter a key prefix.'));

  it.each(['M', 'ABCDEF', 'ma', 'M1', 'MÄ', 'M-A'])('rejects %j', (key) =>
    expect(keyProblem(key, [])).toBe('Use 2 to 5 upper-case Latin letters, like MA.'),
  );

  it('rejects a key another project has', () => expect(keyProblem('ND', ['ND'])).toBe('Another project already uses ND.'));
});

describe('newProjectProblems', () => {
  const taken = { folders: ['nightdokk'], keys: ['ND'] };

  it('has none for a valid project', () => {
    const problems = newProjectProblems({ remote: 'git@github.com:you/my-api.git', folder: 'my-api', key: 'MA', paletteId: null }, taken);
    expect(hasProblems(problems)).toBe(false);
  });

  it('names a problem for each field', () => {
    const problems = newProjectProblems({ remote: '', folder: 'nightdokk', key: 'ND', paletteId: null }, taken);
    expect(Object.keys(problems).sort()).toEqual(['folder', 'key', 'remote']);
    expect(hasProblems(problems)).toBe(true);
  });
});

it('places the project and its config by folder', () => {
  expect(projectPath('my-api')).toBe('projects/my-api');
  expect(configPath('my-api')).toBe('projects-configs/my-api.yml');
});
