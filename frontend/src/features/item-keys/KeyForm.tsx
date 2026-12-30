import { useState, type ReactNode } from 'react';
import { Button, Input } from '@/ui';

export interface KeyFormProps {
  label: string;
  submitLabel: string;
  before?: ReactNode;
  refusal: string | null;
  onSubmit: (key: string) => boolean;
  onDraftChange: () => void;
}

export function KeyForm({ label, submitLabel, before, refusal, onSubmit, onDraftChange }: KeyFormProps) {
  const [draft, setDraft] = useState('');
  return (
    <div className="space-y-1.5">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (onSubmit(draft)) setDraft('');
        }}>
        {before}
        <Input
          aria-label={label}
          placeholder="Key, such as GC-12"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            onDraftChange();
          }}
          className="w-48 font-mono"
        />
        <Button type="submit" size="sm" variant="secondary" disabled={!draft.trim()}>
          {submitLabel}
        </Button>
      </form>
      {refusal ? (
        <p role="alert" className="text-style-caption text-danger-text">
          {refusal}
        </p>
      ) : null}
    </div>
  );
}
