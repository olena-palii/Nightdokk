import { checksWith, judge } from './pullRequestChecks.ts';
import type { PullRequestReading } from './pullRequests.ts';
import { isWithoutAnswer } from './requestQuestions.ts';

export type MergeStep = 'merge' | 'wait' | 'look_again';

export interface ApprovedMerge {
  readonly commit: string;
  readonly without_checks: boolean;
}

export function whyNotMerged(reading: PullRequestReading, commit: string): string | null {
  if (reading.has_conflict === true) return null;
  if (reading.head !== commit) return 'The branch on GitHub has another commit than the one you approved';
  const failed = checksWith(reading, 'failed');
  if (failed.length > 0) return `These checks failed: ${failed.join(', ')}`;
  return 'Its checks give no answer. Check again, or continue without them';
}

export function mergeStep(reading: PullRequestReading, { commit, without_checks }: ApprovedMerge, waited: number): MergeStep {
  if (reading.head !== commit || checksWith(reading, 'failed').length > 0) return 'look_again';
  const { verdict } = judge(reading, commit, waited);
  if (verdict === 'waiting') return 'wait';
  const mayGoOn = verdict === 'passed' || (without_checks && isWithoutAnswer(verdict));
  if (reading.has_conflict === true || !mayGoOn) return 'look_again';
  return reading.has_conflict === null ? 'wait' : 'merge';
}
