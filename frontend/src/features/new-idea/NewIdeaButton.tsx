import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/ui';
import { NewIdeaDialog } from './NewIdeaDialog';

export function NewIdeaButton({ onCreated }: { onCreated: (designId: string) => void }) {
  const [creating, setCreating] = useState(false);
  return (
    <>
      <Button size="sm" variant="primary" aria-haspopup="dialog" onClick={() => setCreating(true)}>
        <Plus size={14} aria-hidden /> New idea
      </Button>
      {creating ? (
        <NewIdeaDialog
          onClose={() => setCreating(false)}
          onCreated={(designId) => {
            setCreating(false);
            onCreated(designId);
          }}
        />
      ) : null}
    </>
  );
}
