import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, cx, focusRing } from '@/ui';
import { ItemKey } from './ItemKey';

export interface KeyedRow {
  id: string;
  key: string;
  title: string;
  icon?: ReactNode;
  note?: string;
  href?: string;
  onOpen?: () => void;
}

const TITLE = 'line-clamp-2 min-w-0 flex-1 text-style-body wrap-anywhere';

function RowTitle({ title, href, onOpen }: KeyedRow) {
  const link = cx(TITLE, 'cursor-pointer text-left hover:underline', focusRing);
  if (onOpen)
    return (
      <button type="button" onClick={onOpen} title={title} className={link}>
        {title}
      </button>
    );
  if (href)
    return (
      <a href={href} title={title} className={link}>
        {title}
      </a>
    );
  return (
    <span title={title} className={TITLE}>
      {title}
    </span>
  );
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
    <ul>
      {rows.map((row) => (
        <li key={row.id} className="flex min-h-8 items-center gap-2">
          {row.icon}
          <ItemKey value={row.key} />
          <RowTitle {...row} />
          {row.note ? <span className="text-style-caption shrink-0">{row.note}</span> : null}
          {onRemove ? (
            <Button size="sm" variant="ghost" aria-label={removeLabel?.(row.key)} onClick={() => onRemove(row.id)}>
              <X size={14} aria-hidden />
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
