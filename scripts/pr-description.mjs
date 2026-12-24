import { fileURLToPath } from 'node:url';

export const MAX_LENGTH = 1200;
export const MAX_BULLETS = 8;
const BULLET = /^[-*+] |^\d+\. /;
const DROPPED = String.raw`[ \t]*(?:[Cc]o-[Aa]uthored-[Bb]y:[^\n<]*<[^\n>]*>|🤖 Generated with \[Claude Code\]\([^\n)]*\))[ \t]*`;
const DROPPED_LINE = new RegExp(String.raw`(?:\r?\n)+${DROPPED}(?=\r?\n|$)|^${DROPPED}(?:\r?\n)*`, 'g');

export function dropAttribution(text) {
  return text.replace(DROPPED_LINE, '');
}

export function checkDescription(description) {
  const text = dropAttribution(description.replace(/\r\n/g, '\n')).trim();
  if (text === '') return ['Write a short paragraph on why the change is needed, then bullets on what changed.'];

  const problems = [];
  let inCode = false;
  let bullets = 0;
  for (const line of text.split('\n')) {
    if (line.trimStart().startsWith('```')) inCode = !inCode;
    if (inCode) continue;
    if (/^#{1,6}\s/.test(line)) {
      problems.push(`Leave out headings such as ${JSON.stringify(line.trim())}: the description becomes a commit body.`);
    }
    if (BULLET.test(line)) bullets += 1;
  }
  if (BULLET.test(text.split('\n')[0])) {
    problems.push('Start with a short paragraph on why the change is needed, before the bullets.');
  }
  if (bullets > MAX_BULLETS) problems.push(`Keep to ${MAX_BULLETS} bullets; it has ${bullets}.`);
  if (text.length > MAX_LENGTH) {
    problems.push(`Keep it to ${MAX_LENGTH} characters; it has ${text.length}. Put review notes in a comment.`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = checkDescription(process.env.PR_BODY ?? '');
  if (problems.length > 0) {
    console.error('Pull request description:');
    for (const problem of problems) console.error(`- ${problem}`);
    process.exit(1);
  }
  console.log('Pull request description has the expected shape.');
}
