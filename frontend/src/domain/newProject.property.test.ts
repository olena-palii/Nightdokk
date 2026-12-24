import fc from 'fast-check';
import { expect, it } from 'vitest';
import { folderProblem, hasProblems, keyProblem, newProjectProblems, remoteProblem, suggestFolder, suggestKey } from './newProject';

const remote = fc.oneof(
  fc.string(),
  fc.stringMatching(/^(https:\/\/github\.com\/|git@github\.com:)[A-Za-z0-9]{1,8}\/[A-Za-z0-9_. -]{1,20}(\.git)?\/{0,2}$/),
);
const folder = fc.stringMatching(/^[a-z0-9]{1,6}(-[a-z0-9]{1,6}){0,7}$/);
const key = fc.stringMatching(/^[A-Z]{2,5}$/);
const validRemote = fc.stringMatching(/^(https:\/\/github\.com\/|git@github\.com:)[a-z0-9]{1,8}\/[a-z0-9-]{1,12}\.git$/);
const padding = fc.constantFrom('', ' ', '\n', '\t ');

it('suggests either no folder or a valid one, and keeps it when suggested again', () => {
  fc.assert(
    fc.property(remote, (value) => {
      const suggested = suggestFolder(value);
      if (suggested) expect(folderProblem(suggested, [])).toBeUndefined();
      expect(suggestFolder(suggested)).toBe(suggested);
    }),
  );
});

it('suggests at most five upper-case letters, and lengthens them when they are taken', () => {
  fc.assert(
    fc.property(folder, (name) => {
      const first = suggestKey(name, []);
      const second = suggestKey(name, [first]);
      expect(first).toMatch(/^[A-Z]{0,5}$/);
      expect(second).toMatch(/^[A-Z]{0,5}$/);
      expect(second.startsWith(first)).toBe(true);
      expect(first === '').toBe(name.replace(/[^a-z]/g, '').length < 2);
      if (first) expect(keyProblem(first, [])).toBeUndefined();
    }),
  );
});

it('accepts a well formed new project and reports each name that is taken', () => {
  fc.assert(
    fc.property(validRemote, folder, key, (address, name, prefix) => {
      const input = { remote: address, folder: name, key: prefix, paletteId: null };
      expect(hasProblems(newProjectProblems(input, { folders: [], keys: [] }))).toBe(false);
      const problems = newProjectProblems(input, { folders: [name], keys: [prefix] });
      expect(Object.keys(problems)).toEqual(['folder', 'key']);
      expect(hasProblems(problems)).toBe(true);
    }),
  );
});

it('judges a remote the same with space around it', () => {
  fc.assert(
    fc.property(remote, padding, padding, (value, before, after) => {
      expect(remoteProblem(`${before}${value}${after}`)).toBe(remoteProblem(value));
    }),
  );
});
