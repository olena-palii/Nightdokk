import { useId } from 'react';
import type { KnowledgeNote } from '@/domain/types';
import { AttachedRuns } from './AttachedRuns';
import { Panel } from '@/ui';
import { AttachRunForm } from './AttachRunForm';

export function NoteAttachments({ note, onOpenRun }: { note: KnowledgeNote; onOpenRun: (runId: string) => void }) {
  const runsHeadingId = useId();
  return (
    <Panel as="aside" aria-label="Attached to this note" className="note-attachments bg-surface-subtle">
      <p className="text-style-overline">Attached to this note</p>
      <section aria-labelledby={runsHeadingId} className="space-y-3">
        <h3 id={runsHeadingId} className="text-style-subheading">
          Runs
        </h3>
        <AttachedRuns note={note} onOpenRun={onOpenRun} />
        <AttachRunForm note={note} />
      </section>
    </Panel>
  );
}
