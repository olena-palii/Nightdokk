import { Button, Panel } from '@/ui';
import { ItemKey } from './ItemKey';

export interface KeyedRow {
  id: string;
  key: string;
  title: string;
  note?: string;
}

export function KeyedRows({
  rows,
  removeLabel,
  onRemove,
}: {
  rows: readonly KeyedRow[];
  removeLabel?: (key: string) => string;
  onRemove?: (id: string) => void;
}) {
  return (
    <Panel as="ul" className="divide-y divide-divider bg-transparent">
      {rows.map((row) => (
        <li key={row.id} className="flex min-h-9 items-center gap-2 px-2.5 py-1">
          <ItemKey value={row.key} />
          <span className="text-style-body min-w-0 flex-1 truncate">{row.title}</span>
          {row.note ? <span className="text-style-caption shrink-0">{row.note}</span> : null}
          {onRemove ? (
            <Button size="sm" variant="ghost" aria-label={removeLabel?.(row.key)} onClick={() => onRemove(row.id)}>
              Remove
            </Button>
          ) : null}
        </li>
      ))}
    </Panel>
  );
}
