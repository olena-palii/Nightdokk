import type { PlanDeviation, PlanOmission } from '@/domain/types';
import { Part } from '@/features/page-part/Part';
import { Panel } from '@/ui';

export function DeviationsSection({ items }: { items: readonly PlanDeviation[] }) {
  if (items.length === 0) return null;
  return (
    <Part title="Implemented differently from plan">
      <Panel as="ul" className="divide-y divide-divider bg-surface-subtle">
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
      </Panel>
    </Part>
  );
}

export function OmissionsSection({ items }: { items: readonly PlanOmission[] }) {
  if (items.length === 0) return null;
  return (
    <Part title="Not implemented">
      <Panel as="ul" className="divide-y divide-divider bg-surface-subtle">
        {items.map((entry) => (
          <li key={entry.item} className="space-y-0.5 px-3 py-2.5">
            <div className="text-style-label text-heading">{entry.item}</div>
            <p className="text-style-caption text-text-secondary">{entry.reason}</p>
          </li>
        ))}
      </Panel>
    </Part>
  );
}
