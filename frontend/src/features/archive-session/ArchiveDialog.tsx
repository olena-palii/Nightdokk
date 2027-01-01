import { Button, Dialog } from '@/ui';

export interface ArchiveDialogProps {
  open: boolean;
  warnings: readonly string[];
  problem?: string | null;
  busy?: boolean;
  onArchive: () => void;
  onClose: () => void;
}

export const ARCHIVE_WARNINGS = {
  stopsAgent: 'The agent is working and will be stopped.',
  uncommittedChanges: 'Changes that are not committed will be deleted.',
};

export function ArchiveDialog({ open, warnings, problem, busy = false, onArchive, onClose }: ArchiveDialogProps) {
  return (
    <Dialog
      open={open}
      title="Archive session?"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Keep session
          </Button>
          <Button variant="secondary" disabled={busy} onClick={onArchive}>
            Archive session
          </Button>
        </>
      }>
      <div className="space-y-2 text-style-body">
        <p>You can’t undo this.</p>
        {warnings.map((warning) => (
          <p key={warning}>{warning}</p>
        ))}
        {problem && (
          <p role="alert" className="text-danger-text">
            {problem}
          </p>
        )}
      </div>
    </Dialog>
  );
}
