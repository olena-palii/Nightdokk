import { useId, useState } from 'react';
import type { Design } from '@/domain/designs';
import { CLOSING_LABELS } from '@/features/design-parts/labels';
import { useDesignsStore } from '@/store/designs';
import { AutoGrowTextArea, Button, Dialog } from '@/ui';

export function CancelDialog({ design, onClose }: { design: Design; onClose: () => void }) {
  const { moveTo } = useDesignsStore();
  const [text, setText] = useState('');
  const id = useId();
  return (
    <Dialog open title={`Cancel design: ${design.id}`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim() === '') return;
          moveTo(design.id, 'cancelled', text);
          onClose();
        }}>
        <div className="space-y-1">
          <label htmlFor={id} className="block text-style-label">
            {CLOSING_LABELS.cancelled}
          </label>
          <AutoGrowTextArea
            id={id}
            rows={3}
            aria-describedby={`${id}-hint`}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <p id={`${id}-hint`} className="text-style-caption">
            The reason stays on the page of the design. You can reopen it later.
          </p>
        </div>
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={onClose}>
            Go back
          </Button>
          <Button size="sm" variant="danger" type="submit" disabled={text.trim() === ''}>
            Cancel design
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
