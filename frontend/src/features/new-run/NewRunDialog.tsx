import { Dialog } from '@/ui';
import { NewRunForm } from './NewRunForm';
import type { NewRunInput } from './newRunTypes';

export function NewRunDialog({
  open,
  only,
  onCreate,
  onClose,
}: {
  open: boolean;
  only?: 'job';
  onCreate: (input: NewRunInput) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} title="Create new" onClose={onClose} className="max-w-2xl">
      <NewRunForm only={only} onCreate={onCreate} onCancel={onClose} />
    </Dialog>
  );
}
