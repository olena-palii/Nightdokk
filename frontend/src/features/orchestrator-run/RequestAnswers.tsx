import { asksAboutChecks } from '@/domain/runPullRequests';
import type { RunPullRequest } from '@/domain/orchestratorRuns';
import type { RunDetail } from '@/domain/runDetails';
import { Button } from '@/ui';
import { CancelOpenedRun } from './CancelOpenedRun';

export type ChecksChoice = 'skip' | 'again';

interface RequestAnswersProps {
  run: RunDetail;
  request: RunPullRequest;
  sending: boolean;
  onChoose: (choice: ChecksChoice) => void;
}

export function RequestAnswers({ run, request, sending, onChoose }: RequestAnswersProps) {
  const asks = asksAboutChecks(request);
  const continued = request.question === null && run.skipped_stages.includes('checks');
  return (
    <>
      {asks && (
        <Button size="sm" variant="primary" disabled={sending} onClick={() => onChoose('skip')}>
          Continue without checks
        </Button>
      )}
      {(asks || continued) && (
        <Button size="sm" variant="secondary" disabled={sending} onClick={() => onChoose('again')}>
          Check again
        </Button>
      )}
      {asks && <CancelOpenedRun run={run} label="Stop the run" />}
    </>
  );
}
