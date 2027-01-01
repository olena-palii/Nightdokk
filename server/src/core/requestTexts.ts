import { countCharacters } from './text.ts';

const CONVENTIONAL = /^(feat|fix|perf|refactor|docs|test|build|ci|chore|revert)(\([a-z0-9-]+\))?!?: \S/;
const TITLE_CHARS = 100;
const SHOWN_SUBJECTS = 7;
const SUBJECT_CHARS = 120;

function cut(text: string, limit: number): string {
  if (countCharacters(text) <= limit) return text;
  const start = Array.from(text).slice(0, limit - 1);
  return `${start.join('').trimEnd()}…`;
}

export function titleFrom(subjects: readonly string[]): string {
  const fitting = subjects.find((subject) => CONVENTIONAL.test(subject));
  return cut(fitting ?? `chore: ${subjects[0] ?? 'update the project'}`, TITLE_CHARS);
}

export function bodyFrom(subjects: readonly string[]): string {
  const shown = subjects.slice(0, SHOWN_SUBJECTS).map((subject) => `- ${cut(subject, SUBJECT_CHARS)}`);
  const hidden = subjects.length - shown.length;
  const more = hidden > 0 ? [`- and ${String(hidden)} more commits`] : [];
  return ['An agent of Nightdokk made this change.', '', ...shown, ...more].join('\n');
}

export function conflictRemark(base: string, bundle: string | null): string {
  if (bundle === null) {
    return (
      'GitHub reports a merge conflict, but your last commit already contains the newest ' +
      `${base} that Nightdokk knows. Look for conflict markers that were left in the files. ` +
      'If there are none, change nothing and say so.'
    );
  }
  const newest = `refs/remotes/origin/${base}`;
  return (
    `The branch ${base} of the project changed in the same places as your work, so your work ` +
    `does not fit anymore. The newest ${base} is in the file ${bundle}. Take it in:\n\n` +
    `git fetch ${bundle} +${newest}:${newest}\ngit merge origin/${base}\n\n` +
    'Resolve every conflict so that both changes keep working, run the tests around them, and ' +
    'commit the merge. Do not rebase, amend or reset the commits that are already there, ' +
    'because they were handed over. If both sides changed the same behavior and the task does ' +
    'not say which one to keep, ask.'
  );
}
