import { useState } from 'react';
import { useRunsStore, type PrDecision } from '@/store/runs';

export interface ReviewDraft {
  comment: string;
  setComment: (comment: string) => void;
  decide: (decision: PrDecision) => void;
}

export function useReviewDraft(runId: string): ReviewDraft {
  const { decidePr } = useRunsStore();
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const setComment = (comment: string) => setDrafts((all) => ({ ...all, [runId]: comment }));
  const decide = (decision: PrDecision) => {
    decidePr(runId, decision);
    setComment('');
  };
  return { comment: drafts[runId] ?? '', setComment, decide };
}
