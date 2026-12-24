import { useState, type ReactNode } from 'react';
import { Button, EmptyState, Panel } from '@/ui';

const INITIAL_VISIBLE = 5;

export function ReportListSection<T>({
  title,
  items,
  emptyText,
  keyOf,
  renderItem,
}: {
  title: string;
  items: readonly T[];
  emptyText: string;
  keyOf: (item: T) => string;
  renderItem: (item: T) => ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const hasMore = items.length > INITIAL_VISIBLE;
  const visibleItems = expanded || !hasMore ? items : items.slice(0, INITIAL_VISIBLE);
  const remaining = items.length - INITIAL_VISIBLE;

  return (
    <Panel padding="md" className="space-y-2">
      <h2 className="text-style-heading">
        {title} ({items.length})
      </h2>

      {items.length === 0 ? (
        <EmptyState>{emptyText}</EmptyState>
      ) : (
        <>
          <ul className="divide-y divide-divider border rounded-panel border-border">
            {visibleItems.map((item) => (
              <li key={keyOf(item)}>{renderItem(item)}</li>
            ))}
          </ul>
          {hasMore ? (
            <div className="pt-1">
              <Button size="sm" variant="secondary" onClick={() => setExpanded((prev) => !prev)}>
                {expanded ? 'Show less' : `Show more (${String(remaining)})`}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </Panel>
  );
}
