import { useState } from 'react';
import { isDirectSession, takesCommands } from '@/domain/sessions';
import { canCancelRun } from '@/domain/runState';
import type { Run } from '@/domain/types';
import { useRunsStore } from '@/store/runs';
import { CancelRunDialog } from '@/features/cancel-run/CancelRunDialog';
import { Button } from '@/ui';

export function CancelRunButton({ run }: { run: Run }) {
  const [confirming, setConfirming] = useState(false);
  const { cancelRun } = useRunsStore();
  const close = () => setConfirming(false);
  if (!takesCommands(run) || !canCancelRun(run)) return null;
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
        Cancel
      </Button>
      <CancelRunDialog
        open={confirming}
        title={run.title}
        text={`This will stop ${run.id}. ${isDirectSession(run) ? 'You can still write to it.' : 'You can still view its history, but you won’t be able to resume it.'}`}
        onCancel={() => cancelRun(run.id)}
        onClose={close}
      />
    </>
  );
}
