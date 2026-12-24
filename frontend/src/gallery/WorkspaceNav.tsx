import { PanelTopClose, PanelTopOpen } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { WorkspaceNavGroup, WorkspaceNavItem } from '@/ui';

export interface WorkspaceNavProps {
  ariaLabel: string;
  groups: readonly WorkspaceNavGroup[];
  header?: ReactNode;
  footer?: ReactNode;
  emptyText?: string;
}

function Destination({ item, compact }: { item: WorkspaceNavItem; compact: boolean }) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      className="destination"
      title={item.label}
      aria-label={item.label}
      onClick={item.onClick}
      aria-current={item.active ? 'page' : undefined}>
      {Icon && <Icon size={16} aria-hidden />}
      <span className={compact && !item.active ? 'sr-only' : 'destination-label'}>{item.label}</span>
      {!!item.count && <b aria-hidden>{item.count}</b>}
    </button>
  );
}
export function WorkspaceNav({ groups, ariaLabel, header, footer, emptyText }: WorkspaceNavProps) {
  const [compact, setCompact] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const active = groups.flatMap((group) => group.items).find((item) => item.active)?.id;
  useEffect(() => {
    const bar = scroll.current;
    const button = bar?.querySelector<HTMLElement>('[aria-current="page"]');
    if (bar && button) bar.scrollLeft = button.offsetLeft - (bar.clientWidth - button.offsetWidth) / 2;
  }, [active, compact]);
  const Toggle = compact ? PanelTopOpen : PanelTopClose;
  return (
    <nav aria-label={ariaLabel} className="workspace-nav">
      <div className="workspace-id">{header}</div>
      {groups.some((group) => group.items.some((item) => item.icon)) && (
        <button
          type="button"
          className="nav-toggle"
          aria-label={compact ? 'Expand navigation' : 'Collapse navigation'}
          aria-expanded={!compact}
          onClick={() => setCompact(!compact)}>
          <Toggle size={17} aria-hidden />
        </button>
      )}
      <div className="destinations" ref={scroll}>
        {groups.length === 0 && emptyText}
        {groups.map((group) => (
          <div key={group.title} role="group" aria-label={group.title}>
            {group.items.map((item) => (
              <Destination item={item} key={item.id} compact={compact} />
            ))}
          </div>
        ))}
        {footer && <div>{footer}</div>}
      </div>
    </nav>
  );
}
