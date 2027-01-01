import { useEffect, useState } from 'react';
import { ARCHIVE_WARNINGS, ArchiveDialog } from './ArchiveDialog';
import { useSending } from '@/features/sending/useSending';
import { useSessionsStore, type ArchiveWarnings } from '@/store/sessions';
import { Button } from '@/ui';

type Preview = ArchiveWarnings | 'loading' | 'failed';

const UNKNOWN_CHANGES = 'Nightdokk could not check for changes that are not committed. If there are any, they will be deleted.';

function warningsOf(preview: Preview): string[] {
  if (preview === 'loading') return [];
  if (preview === 'failed') return [UNKNOWN_CHANGES];
  const { stopsAgent, uncommittedChanges } = preview;
  return [
    ...(stopsAgent ? [ARCHIVE_WARNINGS.stopsAgent] : []),
    ...(uncommittedChanges === null ? [UNKNOWN_CHANGES] : []),
    ...(uncommittedChanges ? [ARCHIVE_WARNINGS.uncommittedChanges] : []),
  ];
}

function ConfirmArchive({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const { archive, previewArchive } = useSessionsStore();
  const [preview, setPreview] = useState<Preview>('loading');
  const { sending, problem, send } = useSending(sessionId);
  useEffect(() => {
    let current = true;
    previewArchive(sessionId).then(
      (warnings) => current && setPreview(warnings),
      () => current && setPreview('failed'),
    );
    return () => {
      current = false;
    };
  }, [previewArchive, sessionId]);
  const onArchive = async () => {
    if (await send(() => archive(sessionId))) onClose();
  };
  return (
    <ArchiveDialog
      open
      warnings={warningsOf(preview)}
      problem={problem && `Nightdokk did not confirm the archive: ${problem}`}
      ready={preview !== 'loading'}
      sending={sending}
      onArchive={() => void onArchive()}
      onClose={onClose}
    />
  );
}

export function ArchiveButton({ sessionId }: { sessionId: string }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
        Archive
      </Button>
      {confirming && <ConfirmArchive sessionId={sessionId} onClose={() => setConfirming(false)} />}
    </>
  );
}
