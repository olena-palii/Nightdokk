import type { ReactNode } from 'react';
import { isReadyForYou } from '@/domain/listedRuns';
import { asksAboutChecks, hasConflict, mayMerge } from '@/domain/runPullRequests';
import type { RequestAnswer, RunPullRequest } from '@/domain/orchestratorRuns';
import type { RunDetail } from '@/domain/runDetails';
import { Button } from '@/ui';

interface RequestAnswersProps {
  run: RunDetail;
  request: RunPullRequest;
  sending: boolean;
  stop: ReactNode;
  onChoose: (choice: RequestAnswer) => void;
}

export function RequestAnswers({ run, request, sending, stop, onChoose }: RequestAnswersProps) {
  const asks = asksAboutChecks(request);
  const continued = request.question === null && run.skipped_stages.includes('checks');
  const conflicts = request.question === null && hasConflict(request);
  return (
    <>
      {isReadyForYou(run) && mayMerge(request) && (
        <Button size="sm" variant="success" disabled={sending} onClick={() => onChoose('merge')}>
          Approve &amp; merge
        </Button>
      )}
      {conflicts && (
        <Button size="sm" variant="primary" disabled={sending} onClick={() => onChoose('conflict/fix')}>
          Fix conflict
        </Button>
      )}
      {asks && (
        <Button size="sm" variant="primary" disabled={sending} onClick={() => onChoose('checks/skip')}>
          Continue without checks
        </Button>
      )}
      {(asks || continued) && (
        <Button size="sm" variant="secondary" disabled={sending} onClick={() => onChoose('checks/again')}>
          Check again
        </Button>
      )}
      {asks && stop}
    </>
  );
}
