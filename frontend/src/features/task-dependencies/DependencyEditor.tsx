import { KeyForm } from '@/features/item-keys/KeyForm';
import { KeyedRows, type KeyedRow } from '@/features/item-keys/KeyedRows';

export interface DependencyEditorProps {
  taskKey: string;
  waitsFor: readonly KeyedRow[];
  waitedForBy: readonly KeyedRow[];
  refusal: string | null;
  waitedForByRefusal: string | null;
  onAdd: (key: string) => boolean;
  onDraftChange: () => void;
  onRemove: (id: string) => void;
  onAddWaitedForBy: (key: string) => boolean;
  onWaitedForByDraftChange: () => void;
  onRemoveWaitedForBy: (id: string) => void;
}

export function DependencyEditor({
  taskKey,
  waitsFor,
  waitedForBy,
  refusal,
  waitedForByRefusal,
  onAdd,
  onDraftChange,
  onRemove,
  onAddWaitedForBy,
  onWaitedForByDraftChange,
  onRemoveWaitedForBy,
}: DependencyEditorProps) {
  return (
    <div className="space-y-4">
      <section aria-label="Waits for" className="space-y-2">
        <h3 className="text-style-overline">Waits for</h3>
        <KeyForm
          label={`Task ${taskKey} waits for`}
          submitLabel="Wait for it"
          refusal={refusal}
          onSubmit={onAdd}
          onDraftChange={onDraftChange}
        />
        {waitsFor.length === 0 ? (
          <p className="text-style-caption">{taskKey} waits for nothing.</p>
        ) : (
          <KeyedRows rows={waitsFor} removeLabel={(key) => `Stop waiting for ${key}`} onRemove={onRemove} />
        )}
      </section>

      <section aria-label="Waited for by" className="space-y-2">
        <h3 className="text-style-overline">Waited for by</h3>
        <KeyForm
          label={`Task that waits for ${taskKey}`}
          submitLabel="Add dependent"
          refusal={waitedForByRefusal}
          onSubmit={onAddWaitedForBy}
          onDraftChange={onWaitedForByDraftChange}
        />
        {waitedForBy.length === 0 ? (
          <p className="text-style-caption">No task waits for {taskKey}.</p>
        ) : (
          <KeyedRows rows={waitedForBy} removeLabel={(key) => `Stop ${key} waiting for ${taskKey}`} onRemove={onRemoveWaitedForBy} />
        )}
      </section>
    </div>
  );
}
