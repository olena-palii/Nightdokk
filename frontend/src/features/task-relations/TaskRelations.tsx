import { useState } from 'react';
import { isTask } from '@/domain/tickets';
import type { BoardTask } from '@/domain/types';
import { KeyForm } from '@/features/item-keys/KeyForm';
import { KeyedRows } from '@/features/item-keys/KeyedRows';
import { useRefusal } from '@/features/item-keys/useRefusal';
import { Button, EmptyState, Select } from '@/ui';
import { useRelations, type OpenTicket, type Relation } from './useRelations';

function RelationGroup({ relation: { label, about, rows, remove } }: { relation: Relation }) {
  return (
    <section aria-label={label}>
      <h3 className="text-style-subheading">{label}</h3>
      <p className="mb-1 text-style-caption">{about}</p>
      <KeyedRows rows={rows} {...(remove ? { removeLabel: remove.label, onRemove: remove.run } : {})} />
    </section>
  );
}

function AddRelation({ relations, usual }: { relations: readonly Relation[]; usual: string }) {
  const options = relations.filter(({ add }) => add);
  const [chosen, setChosen] = useState('');
  const { refusal, attempt, clear } = useRefusal();
  const [refusedKey, setRefusedKey] = useState('');
  const [added, setAdded] = useState(0);
  const relation = options.find(({ id }) => id === chosen) ?? options.find(({ id }) => id === usual);
  if (!relation) return null;
  const ways = refusal === null ? [] : (relation.waysToAdd?.(refusedKey, refusal) ?? []);
  return (
    <section aria-label="Add a relation" className="space-y-1.5">
      <h3 className="text-style-subheading">Add a relation</h3>
      <KeyForm
        key={added}
        label={relation.takesTitle ? 'Title of a new ticket, or a key' : 'Key of the ticket'}
        takesTitle={relation.takesTitle}
        submitLabel="Add"
        refusal={refusal}
        onDraftChange={clear}
        onSubmit={(key) => {
          setRefusedKey(key);
          return attempt(relation.add?.(key) ?? null);
        }}
        before={
          <Select
            aria-label="Kind of relation"
            value={relation.id}
            options={options.map(({ id, label }) => ({ value: id, label }))}
            onChange={(id) => {
              setChosen(id);
              clear();
            }}
            className="w-36"
          />
        }
      />
      {ways.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {ways.map(({ label, add }) => (
            <Button key={label} size="sm" variant="secondary" onClick={() => attempt(add()) && setAdded((count) => count + 1)}>
              {label}
            </Button>
          ))}
        </div>
      ) : null}
      <p className="text-style-caption">{relation.hint}</p>
    </section>
  );
}

export function TaskRelations({ ticket, onOpenTicket }: { ticket: BoardTask; onOpenTicket?: OpenTicket }) {
  const relations = useRelations(ticket, onOpenTicket);
  const present = relations.filter(({ rows }) => rows.length > 0);
  const hasParts = present.some(({ id }) => id === 'parts');
  return (
    <div className="space-y-5">
      {present.length === 0 ? (
        <EmptyState>No relations yet.</EmptyState>
      ) : (
        <div className="space-y-5">
          {present.map((relation) => (
            <RelationGroup key={relation.id} relation={relation} />
          ))}
        </div>
      )}
      <AddRelation relations={relations} usual={isTask(ticket) && !hasParts ? 'depends-on' : 'parts'} />
    </div>
  );
}
