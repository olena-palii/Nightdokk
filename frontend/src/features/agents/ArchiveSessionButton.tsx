import { useState } from 'react';
import { hasUncommittedChanges } from '@/domain/format';
import { canArchive, stopsOnArchive } from '@/domain/sessions';
import type { Run } from '@/domain/types';
import { ARCHIVE_WARNINGS, ArchiveDialog } from '@/features/archive-session/ArchiveDialog';
import { useRunsStore } from '@/store/runs';
import { Button } from '@/ui';

export function ArchiveSessionButton({ run }: { run: Run }) {
  const [confirming, setConfirming] = useState(false);
  const { archiveRun } = useRunsStore();
  if (!canArchive(run)) return null;
  const warnings = [
    ...(stopsOnArchive(run) ? [ARCHIVE_WARNINGS.stopsAgent] : []),
    ...(hasUncommittedChanges(run) ? [ARCHIVE_WARNINGS.uncommittedChanges] : []),
  ];
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
        Archive
      </Button>
      <ArchiveDialog open={confirming} warnings={warnings} onArchive={() => archiveRun(run.id)} onClose={() => setConfirming(false)} />
    </>
  );
}
