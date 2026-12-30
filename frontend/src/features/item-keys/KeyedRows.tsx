import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, cx, focusRing } from '@/ui';
import { ItemKey } from './ItemKey';

export interface KeyedRow {
  id: string;
  key: string;
  title: string;
  icon?: ReactNode;
  status?: ReactNode;
  done?: boolean;
  href?: string;
  onOpen?: () => void;
}

const ROW = 'flex min-h-10 items-center gap-2 @md:min-h-8 @md:py-1';
const TITLE = 'min-w-0 flex-1 truncate text-style-body @md:line-clamp-2 @md:whitespace-normal @md:wrap-anywhere';
const STATUS_SLOT = 'flex shrink-0 items-center @md:w-22';
const REMOVE_SLOT = 'flex w-8 shrink-0 justify-end pointer-coarse:w-10';

function RowTitle({ title, href, onOpen, done }: KeyedRow) {
  const look = cx(TITLE, done && 'text-text-muted');
  const link = cx(look, 'cursor-pointer text-left hover:underline', focusRing);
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
    <span title={title} className={look}>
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
    <ul className="@container">
      {rows.map((row) => (
        <li key={row.id} className={ROW}>
          {row.icon}
          <ItemKey value={row.key} />
          <RowTitle {...row} />
          {row.status ? <span className={STATUS_SLOT}>{row.status}</span> : null}
          <span className={REMOVE_SLOT}>
            {onRemove ? (
              <Button size="sm" variant="ghost" aria-label={removeLabel?.(row.key)} onClick={() => onRemove(row.id)}>
                <X size={14} aria-hidden />
              </Button>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
