import { useState } from 'react';
import { hasUncommittedChanges } from '@/domain/format';
import { canArchive, stopsOnArchive } from '@/domain/sessions';
import type { Run } from '@/domain/types';
import { useRunsStore } from '@/store/runs';
import { Button, Dialog } from '@/ui';

export function ArchiveSessionButton({ run }: { run: Run }) {
  const [confirming, setConfirming] = useState(false);
  const { archiveRun } = useRunsStore();
  const close = () => setConfirming(false);
  if (!canArchive(run)) return null;
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
        Archive
      </Button>
      <Dialog
        open={confirming}
        title="Archive session?"
        onClose={close}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              Keep session
            </Button>
            <Button variant="secondary" onClick={() => archiveRun(run.id)}>
              Archive session
            </Button>
          </>
        }>
        <div className="space-y-2 text-style-body">
          <p>You can’t undo this.</p>
          {stopsOnArchive(run) && <p>The agent is working and will be stopped.</p>}
          {hasUncommittedChanges(run) && <p>Changes that are not committed will be deleted.</p>}
        </div>
      </Dialog>
    </>
  );
}
