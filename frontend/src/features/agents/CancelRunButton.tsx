import { useState } from 'react';
import { isDirectSession, takesCommands } from '@/domain/sessions';
import { canCancelRun } from '@/domain/runState';
import type { Run } from '@/domain/types';
import { useRunsStore } from '@/store/runs';
import { Button, Dialog } from '@/ui';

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
      <Dialog
        open={confirming}
        title="Cancel run?"
        onClose={close}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              Keep run
            </Button>
            <Button variant="secondary" onClick={() => cancelRun(run.id)}>
              Cancel run
            </Button>
          </>
        }>
        <p className="text-style-subheading">{run.title}</p>
        <p className="mt-2 text-style-body">
          This will stop {run.id}.{' '}
          {isDirectSession(run) ? 'You can still write to it.' : 'You can still view its history, but you won’t be able to resume it.'}
        </p>
      </Dialog>
    </>
  );
}
