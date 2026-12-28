import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { cx, focusRing, Input } from '@/ui';

export interface NoteTagsProps {
  noteTitle: string;
  tags: readonly string[];
  onOpenTag: (tag: string) => void;
  onChange: (tags: string[]) => void;
}

export const normalizeTag = (text: string) => text.trim().replace(/^#/, '').replace(/\s+/g, '-').toLowerCase();

export function NoteTags({ noteTitle, tags, onOpenTag, onChange }: NoteTagsProps) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const add = () => {
    const tag = normalizeTag(draft);
    if (tag && !tags.includes(tag)) onChange([...tags, tag]);
    setDraft('');
    setAdding(false);
  };
  return (
    <ul aria-label={`Tags of ${noteTitle}`} className="flex flex-wrap items-center gap-1.5">
      {tags.map((tag) => (
        <li
          key={tag}
          className="inline-flex h-7 items-center gap-0.5 border rounded-badge border-border bg-surface-subtle pr-1 pl-2 text-style-code">
          <button
            type="button"
            aria-label={`Notes with ${tag}`}
            title={`Notes with ${tag}`}
            onClick={() => onOpenTag(tag)}
            className={cx('cursor-pointer text-text hover:text-heading', focusRing)}>
            {tag}
          </button>
          <button
            type="button"
            aria-label={`Remove tag ${tag}`}
            title={`Remove tag ${tag}`}
            onClick={() => onChange(tags.filter((item) => item !== tag))}
            className={cx(
              'inline-flex size-5 rounded-badge cursor-pointer items-center justify-center text-text-muted hover:bg-hover hover:text-heading',
              focusRing,
            )}>
            <X size={14} strokeWidth={2} aria-hidden />
          </button>
        </li>
      ))}
      <li>
        {adding ? (
          <Input
            autoFocus
            aria-label="New tag"
            placeholder="tag"
            value={draft}
            className="h-7 w-36 px-2 py-0 text-style-code"
            onChange={(event) => setDraft(event.target.value)}
            onBlur={add}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                add();
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                setDraft('');
                setAdding(false);
              }
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className={cx(
              'inline-flex h-7 cursor-pointer items-center gap-1 border rounded-badge border-dashed border-border-strong px-2 text-style-label text-text-muted hover:border-highlight-border hover:bg-hover hover:text-heading',
              focusRing,
            )}>
            <Plus size={14} strokeWidth={2} aria-hidden />
            Add tag
          </button>
        )}
      </li>
    </ul>
  );
}
