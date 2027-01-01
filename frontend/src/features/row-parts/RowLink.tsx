import type { MouseEvent, ReactNode } from 'react';
import { cx, focusRing } from '@/ui';

const quietLink = cx(
  'group/link shrink-0 cursor-pointer align-middle whitespace-nowrap text-style-caption hover:text-heading hover:underline',
  focusRing,
);
export const strongLink = cx('shrink-0 cursor-pointer whitespace-nowrap text-style-caption text-accent-text! hover:underline', focusRing);

export function RowLink({
  onClick,
  title,
  strong = false,
  children,
}: {
  onClick: () => void;
  title?: string;
  strong?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      className={strong ? strongLink : quietLink}
      onClick={(event: MouseEvent) => {
        event.stopPropagation();
        onClick();
      }}>
      {children}
    </button>
  );
}
