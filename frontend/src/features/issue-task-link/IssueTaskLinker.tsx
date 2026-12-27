import { KeyForm } from '@/features/item-keys/KeyForm';
import { KeyedRows, type KeyedRow } from '@/features/item-keys/KeyedRows';

export interface IssueTaskLinkerProps {
  issueKey: string;
  linked: readonly KeyedRow[];
  refusal: string | null;
  onLink: (key: string) => boolean;
  onDraftChange: () => void;
  onUnlink: (taskId: string) => void;
}

export function IssueTaskLinker({ issueKey, linked, refusal, onLink, onDraftChange, onUnlink }: IssueTaskLinkerProps) {
  return (
    <div className="space-y-3">
      <KeyForm
        label={`Task that fixes ${issueKey}`}
        submitLabel="Link task"
        refusal={refusal}
        onSubmit={onLink}
        onDraftChange={onDraftChange}
      />
      {linked.length === 0 ? (
        <p className="text-style-caption">No task fixes {issueKey} yet.</p>
      ) : (
        <KeyedRows rows={linked} removeLabel={(key) => `Unlink ${key}`} onRemove={onUnlink} />
      )}
    </div>
  );
}
