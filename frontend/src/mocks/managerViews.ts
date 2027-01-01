import type { ManagerView } from '@/domain/approvals';
import type { Run, RunVerdict } from '@/domain/types';

export const MANAGER_VIEWS: Readonly<Record<string, ManagerView>> = {
  'run-103': { risk: 'the change affects how amounts of money are read from a file.' },
};

const SEEDED_VERDICTS: Readonly<Record<string, RunVerdict>> = {
  'run-103': { managerId: 'statement-import', decision: 'left', reason: 'the change affects how amounts of money are read from a file.' },
  'run-096': {
    managerId: 'run-reliability',
    decision: 'approved',
    reason: 'it only adds a wait time for a busy database, and the test of parallel writes passes.',
  },
  'run-080': { managerId: 'run-reliability', decision: 'approved', reason: 'the change is small and easy to undo, and every check passed.' },
  'run-077': { managerId: 'statement-import', decision: 'approved', reason: 'it only shows a time on a screen, as the task asked.' },
};

export function withSeededVerdict(run: Run): Run {
  const verdict = SEEDED_VERDICTS[run.id];
  return verdict ? { ...run, verdict } : run;
}
