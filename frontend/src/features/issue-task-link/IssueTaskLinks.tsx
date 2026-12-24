import { useState } from 'react';
import type { IssueRecord } from '@/domain/types';
import { Button, Dialog } from '@/ui';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { KeyForm } from '@/features/item-keys/KeyForm';
import { KeyedRows, type KeyedRow } from '@/features/item-keys/KeyedRows';
import { useIssueTaskLinker } from './useIssueTaskLinker';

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

export function IssueTaskLinks({ issue }: { issue: IssueRecord }) {
  const [open, setOpen] = useState(false);
  const { linker, clearRefusal } = useIssueTaskLinker(issue);

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {linker.linked.map(({ key }) => (
        <ItemKey key={key} value={key} />
      ))}
      <Button size="sm" variant="ghost" aria-label={`Tasks that fix ${issue.key}`} onClick={() => setOpen(true)}>
        {linker.linked.length === 0 ? 'Link task' : 'Edit'}
      </Button>
      {open ? (
        <Dialog
          open
          title={`Tasks that fix ${issue.key}`}
          onClose={() => {
            setOpen(false);
            clearRefusal();
          }}>
          <IssueTaskLinker {...linker} />
        </Dialog>
      ) : null}
    </div>
  );
}
