import { fileURLToPath } from 'node:url';

export const MAX_LENGTH = 1200;
export const MAX_BULLETS = 8;
const BULLET = /^\s*(?:[-*+]|\d+[.)])\s/;
const HEADING = /^ {0,3}#{1,6}(?:\s|$)|<h[1-6][\s>]/i;
const UNDERLINE = /^ {0,3}(?:=+|-+)\s*$/;
const FENCE = /^\s*(?:```|~~~)/;
const DROPPED = String.raw`[ \t]*(?:[Cc]o-[Aa]uthored-[Bb]y:[^\n<]*<[^\n>]*>|🤖 Generated with \[Claude Code\]\([^\n)]*\))[ \t]*`;
const DROPPED_LINE = new RegExp(String.raw`(?:\r?\n)+${DROPPED}(?=\r?\n|$)|^${DROPPED}(?:\r?\n)*`, 'g');

export function dropAttribution(text) {
  return text.replace(DROPPED_LINE, '');
}

function blankCode(lines) {
  let inCode = false;
  const kept = lines.map((line) => {
    const fence = FENCE.test(line);
    if (fence) inCode = !inCode;
    return fence || inCode ? '' : line;
  });
  return { lines: kept, unclosed: inCode };
}

const isText = (line) => line !== undefined && line.trim() !== '' && !BULLET.test(line);

function findHeadings(lines) {
  return lines.filter((line, i) => HEADING.test(line) || (isText(line) && UNDERLINE.test(lines[i + 1] ?? '')));
}

function countParagraphs(lines) {
  return lines.filter((line, i) => isText(line) && !/^\s/.test(line) && (lines[i - 1] ?? '').trim() === '').length;
}

export function checkDescription(description) {
  const text = dropAttribution(description.replace(/\r\n/g, '\n')).trim();
  if (text === '') return ['Write a short paragraph on why the change is needed, then bullets on what changed.'];

  const { lines, unclosed } = blankCode(text.split('\n'));
  const headings = findHeadings(lines);
  const bullets = lines.filter((line) => BULLET.test(line)).length;
  const paragraphs = countParagraphs(lines);
  const problems = headings.map(
    (line) => `Leave out headings such as ${JSON.stringify(line.trim())}: the description becomes a commit body.`,
  );
  if (!isText(lines[0])) problems.push('Start with a short paragraph on why the change is needed, before the bullets.');
  if (headings.length === 0 && paragraphs > 1) {
    problems.push(`Keep to one paragraph on why, then bullets on what changed; it has ${paragraphs} paragraphs.`);
  }
  if (unclosed) problems.push('Close the code block: nothing after it can be checked.');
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
