import { useState, type SubmitEvent } from 'react';
import { DECISION_LABELS, ISSUE_LIMITS, type DecisionKind, type RunIssue, type RunIssueDecision } from '@/domain/runIssues';
import { Select, TextArea, type SelectOption, Panel } from '@/ui';
import { FormFooter } from './FormFooter';
import { useSave } from './useSave';

type Usefulness = 'unrated' | 'useful' | 'not_useful';

const USEFUL: Record<Usefulness, boolean | null> = { unrated: null, useful: true, not_useful: false };
const USEFUL_OPTIONS: readonly SelectOption<Usefulness>[] = [
  { value: 'unrated', label: 'Not rated' },
  { value: 'useful', label: 'Useful' },
  { value: 'not_useful', label: 'Not useful' },
];
const KIND_OPTIONS: readonly SelectOption<DecisionKind>[] = (Object.keys(DECISION_LABELS) as DecisionKind[]).map((value) => ({
  value,
  label: DECISION_LABELS[value],
}));

function usefulness(decision: RunIssueDecision | null): Usefulness {
  if (decision === null || decision.useful === null) return 'unrated';
  return decision.useful ? 'useful' : 'not_useful';
}

export function DecisionForm({
  issue,
  onDecide,
  onClose,
}: {
  issue: RunIssue;
  onDecide: (decision: RunIssueDecision) => Promise<void>;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<DecisionKind>(issue.decision?.kind ?? 'fix_now');
  const [reason, setReason] = useState(issue.decision?.reason ?? '');
  const [useful, setUseful] = useState<Usefulness>(usefulness(issue.decision));
  const { error, sending, save } = useSave('The decision was not saved.');

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (reason.trim() === '') return;
    save(() => onDecide({ kind, reason: reason.trim(), useful: USEFUL[useful] }), onClose);
  };

  return (
    <Panel as="form" padding="sm" onSubmit={submit} aria-label={`Decision for ${issue.title}`} className="space-y-3 bg-transparent">
      <div className="flex flex-wrap gap-3">
        <label className="block space-y-1">
          <span className="text-style-label">Decision</span>
          <Select value={kind} options={KIND_OPTIONS} onChange={setKind} disabled={sending} />
        </label>
        <label className="block space-y-1">
          <span className="text-style-label">Usefulness of the issue</span>
          <Select value={useful} options={USEFUL_OPTIONS} onChange={setUseful} disabled={sending} />
        </label>
      </div>
      <label className="block space-y-1">
        <span className="text-style-label">Reason</span>
        <TextArea
          rows={2}
          maxLength={ISSUE_LIMITS.text}
          readOnly={sending}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <FormFooter
        error={error}
        submitLabel="Save decision"
        disabled={sending || reason.trim() === ''}
        sending={sending}
        onCancel={onClose}
      />
    </Panel>
  );
}
