import type { ReactNode } from 'react';
import { cx, focusRing } from '@/ui';

export function LoopLink({ onClick, children, className }: { onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button type="button" onClick={onClick} className={cx('cursor-pointer text-left hover:underline', focusRing, className)}>
      {children}
    </button>
  );
}
