import { useState } from 'react';

import type { KnowledgeNote } from '@/domain/types';
import { Button, Select } from '@/ui';
import { useRunsStore } from '@/store/runs';
import { useNotesStore } from '@/store/notes';

export function AttachRunForm({ note }: { note: KnowledgeNote }) {
  const { runs } = useRunsStore();
  const { attachRunToNote } = useNotesStore();
  const [runId, setRunId] = useState('');
  const candidates = runs.filter((run) => (note.projectId === null || run.projectId === note.projectId) && !note.runIds.includes(run.id));

  if (candidates.length === 0) {
    return (
      <p className="text-style-caption">
        {note.projectId === null ? 'There are no other runs to attach.' : 'There are no other runs in this project to attach.'}
      </p>
    );
  }

  return (
    <form
      aria-label="Attach a run"
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!runId) return;
        attachRunToNote(note.id, runId);
        setRunId('');
      }}>
      <div className="min-w-0 flex-1 basis-52">
        <Select
          aria-label="Run to attach"
          className="w-full"
          value={runId}
          onChange={setRunId}
          options={[
            { value: '', label: 'Choose a run' },
            ...candidates.map((run) => ({ value: run.id, label: `${run.id} · ${run.title}` })),
          ]}
        />
      </div>
      <Button type="submit" disabled={!runId}>
        Attach run
      </Button>
    </form>
  );
}
