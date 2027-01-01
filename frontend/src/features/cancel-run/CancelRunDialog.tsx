import { Button, Dialog } from '@/ui';

export interface CancelRunDialogProps {
  open: boolean;
  title: string;
  text: string;
  problem?: string | null;
  busy?: boolean;
  canKeep?: boolean;
  onCancel: () => void;
  onClose: () => void;
}

export function CancelRunDialog({ open, title, text, problem, busy = false, canKeep = true, onCancel, onClose }: CancelRunDialogProps) {
  return (
    <Dialog
      open={open}
      title="Cancel run?"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" disabled={busy || !canKeep} onClick={onClose}>
            Keep run
          </Button>
          <Button variant="secondary" disabled={busy} onClick={onCancel}>
            Cancel run
          </Button>
        </>
      }>
      <p className="text-style-subheading">{title}</p>
      <p className="mt-2 text-style-body">{text}</p>
      {problem && (
        <p role="alert" className="mt-2 text-style-body text-danger-text">
          {problem}
        </p>
      )}
    </Dialog>
  );
}
