import { runStatus } from '@/domain/format';

import type { KnowledgeNote } from '@/domain/types';
import { Badge, Button, cx, focusRing, Panel } from '@/ui';
import { useRunsStore } from '@/store/runs';
import { useNotesStore } from '@/store/notes';

export interface AttachedRunsProps {
  note: KnowledgeNote;
  onOpenRun: (runId: string) => void;
}

export function AttachedRuns({ note, onOpenRun }: AttachedRunsProps) {
  const { runs } = useRunsStore();
  const { detachRunFromNote } = useNotesStore();

  if (note.runIds.length === 0) {
    return <p className="text-style-body text-text-muted">No runs attached yet.</p>;
  }

  return (
    <Panel as="ul" aria-label="Attached runs" className="divide-y divide-divider bg-transparent">
      {note.runIds.map((runId) => {
        const run = runs.find((item) => item.id === runId);
        const status = run ? runStatus(run) : null;
        return (
          <li key={runId} className="flex flex-wrap items-center gap-2 px-3 py-2">
            <div className="min-w-0 flex-1 basis-40">
              {run ? (
                <button
                  type="button"
                  className={cx('cursor-pointer text-left text-style-label text-heading underline-offset-2 hover:underline', focusRing)}
                  onClick={() => onOpenRun(runId)}>
                  {run.title}
                </button>
              ) : (
                <p className="text-style-body text-text-muted">This run no longer exists.</p>
              )}
              <p className="text-style-code text-text-muted">{runId}</p>
            </div>
            {status ? <Badge tone={status.tone}>{status.label}</Badge> : null}
            <Button variant="ghost" size="sm" aria-label={`Detach ${runId}`} onClick={() => detachRunFromNote(note.id, runId)}>
              Detach
            </Button>
          </li>
        );
      })}
    </Panel>
  );
}
