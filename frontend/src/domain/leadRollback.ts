import type { RollbackStarter } from './leadSetup';

export interface ReportedProblem {
  says: string;
  words: readonly string[];
  target: string;
  proven: boolean;
}

export type RollbackTarget = { title: string; state: 'open' | 'gone' | 'old' } | { title: string; state: 'stuck'; why: string };

export interface ProblemAnswer {
  text: string;
  rollBack?: true;
  asks?: true;
}

export function problemIn(message: string, problems: readonly ReportedProblem[]): ReportedProblem | null {
  const said = message.trim().toLowerCase();
  if (said.endsWith('?')) return null;
  return problems.find(({ words }) => words.every((word) => said.includes(word))) ?? null;
}

export const saysYes = (message: string) => /^\s*(yes([ ,]+(please|do it|roll it back))?|do it|roll it back)\s*[.!]?\s*$/i.test(message);

const BLOCKED = {
  gone: () => 'It is rolled back already.',
  old: () => 'It is older than the last update, so I cannot roll it back. Agents can repair it.',
};

const done = (title: string) => `I rolled back “${title}”. It is gone from your Nightdokk after the next update.`;

export function answerProblem(starter: RollbackStarter, proven: boolean, target: RollbackTarget): ProblemAnswer {
  const { title } = target;
  const cause = proven ? `“${title}” causes it, and I have proven that.` : `“${title}” may cause it, but that is not proven.`;
  if (target.state === 'stuck') return { text: `${cause} ${target.why}. Agents can repair it.` };
  if (target.state !== 'open') return { text: `${cause} ${BLOCKED[target.state]()}` };
  if (starter === 'you') return { text: `${cause} I suggest a rollback: press Rollback beside it in Project history.` };
  if (starter === 'auto' && !proven) return { text: `${cause} Shall I roll it back? Answer yes, and I do it.`, asks: true };
  return { text: `${cause} ${done(title)}`, rollBack: true };
}

export function confirmedRollback(starter: RollbackStarter, target: RollbackTarget): ProblemAnswer {
  if (starter === 'you') return { text: 'Only you start rollbacks now: press Rollback beside the change in Project history.' };
  if (target.state !== 'open') return { text: 'I cannot roll it back any more.' };
  return { text: done(target.title), rollBack: true };
}
