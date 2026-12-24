import type { KnowledgeNote } from '@/domain/types';
import { NoteAttachments } from './NoteAttachments';
import { ObsidianLink } from './ObsidianLink';

export interface NoteActionsProps {
  note: KnowledgeNote;
  onOpenRun: (runId: string) => void;
}

export function NoteEnd({ note }: { note: KnowledgeNote }) {
  return (
    <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-divider pt-4">
      <ObsidianLink file={note.path}>Open note in Obsidian</ObsidianLink>
    </div>
  );
}

/** @galleryOnly */
export function NoteActions({ note, onOpenRun }: NoteActionsProps) {
  return (
    <>
      <NoteEnd note={note} />
      <NoteAttachments note={note} onOpenRun={onOpenRun} />
    </>
  );
}
