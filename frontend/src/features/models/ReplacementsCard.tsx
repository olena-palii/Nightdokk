import { GripVertical, Plus, Trash2 } from 'lucide-react';
import { useId } from 'react';
import { movedItem, type ReplacementRow } from '@/domain/models';
import { newId } from '@/domain/newId';
import { useModelsStore } from '@/store/models';
import { Button, Panel } from '@/ui';
import { ModelChips } from './ModelChips';
import { useDropSort } from './useDropSort';

export function ReplacementsCard() {
  const { settings, change } = useModelsStore();
  const headingId = useId();
  const rows = settings.replacements;
  const setRows = (replacements: readonly ReplacementRow[]) => change({ ...settings, replacements });
  const sort = useDropSort(useId(), (from, to) => setRows(movedItem(rows, from, to)));
  return (
    <Panel as="section" padding="md" aria-labelledby={headingId} className="space-y-3">
      <div>
        <h2 id={headingId} className="text-style-heading">
          Replacements
        </h2>
        <p className="text-style-caption text-text-muted">Used when the model of an agent cannot work.</p>
      </div>
      <ol aria-label="Replacement rows" className="space-y-2">
        {rows.map((row, index) => {
          const name = `row ${String(index + 1)}`;
          return (
            <Panel as="li" key={row.id} padding="sm" {...sort.item(index)} className="flex items-center gap-2 data-over:bg-highlight">
              <Button size="sm" variant="ghost" aria-label={`Move ${name}`} className="cursor-grab touch-none" {...sort.handle(index)}>
                <GripVertical size={14} aria-hidden />
              </Button>
              <div className="min-w-0 flex-1">
                <ModelChips
                  name={name}
                  models={row.models}
                  onChange={(models) => setRows(rows.map((item) => (item.id === row.id ? { ...item, models } : item)))}
                />
              </div>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Remove ${name}`}
                onClick={() => setRows(rows.filter((item) => item.id !== row.id))}>
                <Trash2 size={14} aria-hidden />
              </Button>
            </Panel>
          );
        })}
      </ol>
      <Button size="sm" variant="ghost" onClick={() => setRows([...rows, { id: newId(), models: [] }])}>
        <Plus size={14} aria-hidden /> Add row
      </Button>
    </Panel>
  );
}
