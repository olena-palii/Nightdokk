import type { ReactNode } from 'react';
import { CircleCheck } from 'lucide-react';

export function Good({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <CircleCheck size={16} aria-hidden className="shrink-0 text-success-text" />
      {children}
    </span>
  );
}
