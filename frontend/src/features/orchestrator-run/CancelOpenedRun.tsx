import { useState } from 'react';
import { listedTab, shortId } from '@/domain/listedRuns';
import type { RunDetail } from '@/domain/runDetails';
import { CancelRunDialog } from '@/features/cancel-run/CancelRunDialog';
import { useSending } from '@/features/sending/useSending';
import { useOrchestratorRunsStore } from '@/store/orchestratorRuns';
import { useRunDetailsStore } from '@/store/runDetails';
import { Button } from '@/ui';

const UNCONFIRMED = 'Nightdokk did not answer, so the run may already be cancelled. This page shows it once Nightdokk answers again.';

export function CancelOpenedRun({ run, label = 'Cancel' }: { run: RunDetail; label?: string }) {
  const [confirming, setConfirming] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const { cancel } = useRunDetailsStore();
  const { readAgain } = useOrchestratorRunsStore();
  const { sending, problem, send } = useSending(run.id);
  if (listedTab(run) === 'done') return null;
  const stops = run.state === 'failed' ? '' : `This will stop ${shortId(run.id)}. `;
  const onCancel = async () => {
    const accepted = await send(async () => {
      setUnconfirmed(false);
      const unclear = (await cancel(run.id)) === 'unconfirmed';
      setUnconfirmed(unclear);
      setConfirming(unclear);
    });
    if (!accepted) setConfirming(true);
    readAgain();
  };
  return (
    <>
      <Button variant="secondary" size="sm" disabled={sending} onClick={() => setConfirming(true)}>
        {label}
      </Button>
      <CancelRunDialog
        open={confirming}
        title={run.title}
        text={`${stops}You can still view its history, but you won’t be able to resume it.`}
        problem={unconfirmed ? UNCONFIRMED : problem && `The run was not cancelled: ${problem}`}
        canKeep={!unconfirmed}
        busy={sending}
        onCancel={() => void onCancel()}
        onClose={() => setConfirming(false)}
      />
    </>
  );
}
