import { useState } from 'react';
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
        <p className="text-style-subheading">{run.title}</p>
        {stopsOnArchive(run) && (
          <p className="mt-2 text-style-body">The agent is working. Archiving stops it, and the session shows Cancelled.</p>
        )}
        <p className="mt-2 text-style-body">
          {run.id} moves to Archived. You can still read it, but you can’t write to it again. Its files stay where they are.
        </p>
      </Dialog>
    </>
  );
}
