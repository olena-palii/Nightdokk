import { useState } from 'react';
import { Button, Dialog, TextArea } from '@/ui';

interface RollbackDialogProps {
  title: string;
  onClose: () => void;
  onRollBack: (reason: string) => void;
}

export function RollbackDialog({ title, onClose, onRollBack }: RollbackDialogProps) {
  const [reason, setReason] = useState('');
  return (
    <Dialog
      open
      title="What was wrong?"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => onRollBack(reason)}>
            Rollback
          </Button>
        </>
      }>
      <div className="space-y-3">
        <p className="text-style-body wrap-anywhere">
          Nightdokk makes a pull request that takes out <strong>{title}</strong> and merges it if the automatic tests pass.
        </p>
        <TextArea
          aria-label="What was wrong?"
          rows={3}
          placeholder="You may leave this empty"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>
    </Dialog>
  );
}
