import { useState, type ReactNode } from 'react';
import { TITLE_MAX } from '@/domain/tickets';
import { Button, Input } from '@/ui';

export interface KeyFormProps {
  label: string;
  submitLabel: string;
  before?: ReactNode;
  takesTitle?: boolean;
  refusal: string | null;
  onSubmit: (key: string) => boolean;
  onDraftChange: () => void;
}

export function KeyForm({ label, submitLabel, before, takesTitle = false, refusal, onSubmit, onDraftChange }: KeyFormProps) {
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
          placeholder={takesTitle ? 'Title of a new ticket, or a key' : 'Key, such as GC-12'}
          maxLength={TITLE_MAX}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            onDraftChange();
          }}
          className={takesTitle ? 'min-w-48 flex-1' : 'w-48 font-mono'}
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
