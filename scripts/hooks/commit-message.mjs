import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkTitle } from '../pr-title.mjs';

const WRITTEN_BY_GIT = [
  /^Merge (branch|branches|remote-tracking branch|remote-tracking branches|tag|tags|commit|commits) '/,
  /^(Revert|Reapply) "/,
  /^(fixup|squash|amend)! \S/,
];

export function firstLine(message) {
  return (
    message
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line !== '' && !line.startsWith('#')) ?? ''
  );
}

export function checkMessage(message) {
  const subject = firstLine(message);
  return WRITTEN_BY_GIT.some((format) => format.test(subject)) ? [] : checkTitle(subject);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const message = readFileSync(process.argv[2], 'utf8');
  const problems = checkMessage(message);
  if (problems.length > 0) {
    console.error(`First line of the commit message: ${JSON.stringify(firstLine(message))}`);
    for (const problem of problems) console.error(`- ${problem}`);
    process.exit(1);
  }
}
