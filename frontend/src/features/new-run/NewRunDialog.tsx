import { Dialog } from '@/ui';
import { NewRunForm } from './NewRunForm';
import type { NewRunInput } from './newRunTypes';

export function NewRunDialog({ open, onCreate, onClose }: { open: boolean; onCreate: (input: NewRunInput) => void; onClose: () => void }) {
  return (
    <Dialog open={open} title="Create new" onClose={onClose} className="max-w-2xl">
      <NewRunForm onCreate={onCreate} onCancel={onClose} />
    </Dialog>
  );
}
