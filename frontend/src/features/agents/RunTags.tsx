import { useState } from 'react';

import type { Run } from '@/domain/types';
import { Input, TagList } from '@/ui';
import { useRunsStore } from '@/store/runs';

export function RunTags({ run }: { run: Run }) {
  const { addRunTag, removeRunTag } = useRunsStore();
  const [draft, setDraft] = useState('');
  return (
    <div className="flex flex-wrap items-center gap-2">
      <TagList tags={run.tags} onRemove={(tag) => removeRunTag(run.id, tag)} />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          addRunTag(run.id, draft);
          setDraft('');
        }}>
        <Input
          aria-label="Add tag"
          placeholder="+ tag"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className="w-24 py-0.5 text-style-caption"
        />
      </form>
    </div>
  );
}
