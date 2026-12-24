import { Layers, type LucideIcon } from 'lucide-react';
import type { StatusTone } from './Badge';
import type { Destination } from './PageIcon';
export interface WorkspaceNavItem {
  icon?: LucideIcon;
  page?: Destination;
  id: string;
  label: string;
  active: boolean;
  onClick: () => void;
  count?: number;
  tone?: StatusTone;
}

export interface WorkspaceNavGroup {
  title: string;
  items: readonly WorkspaceNavItem[];
}

export function DockMark({ icon: Icon = Layers, label }: { icon?: LucideIcon; label?: string }) {
  return (
    <span className="grid size-7 rounded-control shrink-0 place-items-center bg-primary text-on-primary">
      <Icon size={17} role={label ? 'img' : undefined} aria-label={label} aria-hidden={!label} />
    </span>
  );
}
