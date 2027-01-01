import { useState } from 'react';
import { listedTab, shortId } from '@/domain/listedRuns';
import type { RunDetail } from '@/domain/runDetails';
import { CancelRunDialog } from '@/features/cancel-run/CancelRunDialog';
import { useSending } from '@/features/sending/useSending';
import { useOrchestratorRunsStore } from '@/store/orchestratorRuns';
import { useRunDetailsStore } from '@/store/runDetails';
import { Button } from '@/ui';

export function CancelOpenedRun({ run }: { run: RunDetail }) {
  const [confirming, setConfirming] = useState(false);
  const { cancel } = useRunDetailsStore();
  const { readAgain } = useOrchestratorRunsStore();
  const { sending, problem, send } = useSending(run.id);
  if (listedTab(run) === 'done') return null;
  const stops = run.state === 'failed' ? '' : `This will stop ${shortId(run.id)}. `;
  const onCancel = async () => {
    setConfirming(!(await send(() => cancel(run.id))));
    readAgain();
  };
  return (
    <>
      <Button variant="secondary" size="sm" disabled={sending} onClick={() => setConfirming(true)}>
        Cancel
      </Button>
      <CancelRunDialog
        open={confirming}
        title={run.title}
        text={`${stops}You can still view its history, but you won’t be able to resume it.`}
        problem={problem && `The run was not cancelled: ${problem}`}
        busy={sending}
        onCancel={() => void onCancel()}
        onClose={() => setConfirming(false)}
      />
    </>
  );
}
