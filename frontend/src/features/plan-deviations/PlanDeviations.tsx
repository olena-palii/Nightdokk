import type { PlanDeviation, PlanOmission } from '@/domain/types';

export function DeviationsSection({ items }: { items: readonly PlanDeviation[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-label="Implemented differently from plan" className="space-y-2">
      <h3 className="text-style-heading">Implemented differently from plan</h3>
      <ul className="divide-y divide-divider border rounded-panel border-border bg-surface-subtle">
        {items.map((item) => (
          <li key={item.planned} className="space-y-1 px-3 py-2.5">
            <div className="text-style-body text-heading">{item.actual}</div>
            <div className="text-style-caption text-text-muted">
              <span className="font-medium text-text">Instead of:</span> {item.planned}
            </div>
            <p className="text-style-caption text-text-secondary">
              <span className="font-medium text-text">Why:</span> {item.reason}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function OmissionsSection({ items }: { items: readonly PlanOmission[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-label="Not implemented" className="space-y-2">
      <h3 className="text-style-heading">Not implemented</h3>
      <ul className="divide-y divide-divider border rounded-panel border-border bg-surface-subtle">
        {items.map((entry) => (
          <li key={entry.item} className="space-y-0.5 px-3 py-2.5">
            <div className="text-style-label text-heading">{entry.item}</div>
            <p className="text-style-caption text-text-secondary">{entry.reason}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
