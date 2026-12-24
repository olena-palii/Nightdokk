import { fileURLToPath } from 'node:url';

export const TYPES = ['feat', 'fix', 'perf', 'refactor', 'docs', 'test', 'build', 'ci', 'chore', 'revert'];
const MAX_LENGTH = 100;
const FORMAT = new RegExp(`^(${TYPES.join('|')})(\\([a-z0-9-]+\\))?!?: \\S`);
const TICKET = /\b[A-Z]{2,5}-\d+\b/;

export function checkTitle(title) {
  const problems = [];
  if (!FORMAT.test(title)) {
    problems.push(`Write it as "type(scope): summary", where type is one of: ${TYPES.join(', ')}. The scope is optional.`);
  }
  if (TICKET.test(title)) problems.push('Leave the ticket key out: it is linked to the run, not written in the title.');
  if (title.length > MAX_LENGTH) problems.push(`Keep it to ${MAX_LENGTH} characters; it has ${title.length}.`);
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const title = process.env.PR_TITLE ?? '';
  const problems = checkTitle(title);
  if (problems.length > 0) {
    console.error(`Pull request title: ${JSON.stringify(title)}`);
    for (const problem of problems) console.error(`- ${problem}`);
    process.exit(1);
  }
  console.log(`Pull request title follows Conventional Commits: ${title}`);
}
