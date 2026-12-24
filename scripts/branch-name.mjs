import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TYPES } from './pr-title.mjs';

const FORMAT = new RegExp(`^(${TYPES.join('|')})/[a-z0-9]+(-[a-z0-9]+)*$`);
const HEADS = 'refs/heads/';
const DELETED = /^0+$/;
const DEFAULT_BRANCH = 'main';

export function checkBranch(name) {
  if (FORMAT.test(name)) return [];
  return [
    `Write it as "type/short-summary", such as "ci/faster-checks", in lowercase letters, digits and hyphens, where type is one of: ${TYPES.join(', ')}.`,
    'Rename the branch with "git branch -m type/short-summary", then push it with "git push -u origin HEAD".',
    'A pull request cannot change its branch: if one is open, close it and open a new one from the renamed branch.',
  ];
}

export function pushedBranches(lines) {
  return lines
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter(([, localSha, remoteRef]) => remoteRef?.startsWith(HEADS) && !DELETED.test(localSha))
    .map(([, , remoteRef]) => remoteRef.slice(HEADS.length))
    .filter((name) => name !== DEFAULT_BRANCH);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const names = process.argv[2] === 'pre-push' ? pushedBranches(readFileSync(0, 'utf8')) : [process.env.BRANCH ?? ''];
  for (const name of names) {
    const problems = checkBranch(name);
    if (problems.length === 0) {
      console.log(`Branch name follows the Conventional Commits types: ${name}`);
      continue;
    }
    console.error(`Branch name: ${JSON.stringify(name)}`);
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1;
  }
}
