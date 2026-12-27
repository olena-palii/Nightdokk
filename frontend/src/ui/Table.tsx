import type { ReactNode } from 'react';
import { cx } from './cx';

export interface TableProps {
  children: ReactNode;
  className?: string;
}

export function Table({ children, className }: TableProps) {
  return <table className={cx('relative w-full tabular-nums border-collapse text-style-body text-left', className)}>{children}</table>;
}

export function TableHead({ children, className, sticky = false }: TableProps & { sticky?: boolean }) {
  return (
    <thead className={sticky ? 'sticky top-0 z-(--layer-sticky) bg-table-head' : undefined}>
      <tr className={cx('bg-table-head', className)}>{children}</tr>
    </thead>
  );
}

export interface TableHeaderCellProps {
  children: ReactNode;
  align?: 'left' | 'right';
  className?: string;
}

export function TableHeaderCell({ children, align = 'left', className }: TableHeaderCellProps) {
  return (
    <th
      scope="col"
      className={cx(
        'relative px-cell-x py-head-cell-y text-style-overline first:pl-cell-edge last:pr-cell-edge',
        'after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-divider',
        align === 'right' && 'text-right',
        className,
      )}>
      {children}
    </th>
  );
}

export function TableBody({ children, className }: TableProps) {
  return <tbody className={cx('table-rows', className)}>{children}</tbody>;
}

export interface TableRowProps {
  children: ReactNode;
  selected?: boolean;
  hoverable?: boolean;
  onClick?: () => void;
  className?: string;
}

export function TableRow({ children, selected = false, hoverable = true, onClick, className }: TableRowProps) {
  return (
    <tr
      aria-selected={onClick ? selected : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={(event) => {
        if (onClick && event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          onClick();
        }
      }}
      onClick={
        onClick &&
        (() => {
          if (window.getSelection()?.isCollapsed === false) return;
          onClick();
        })
      }
      className={cx(
        onClick && 'focus-visible:focus-outline-inset',
        selected ? 'bg-highlight text-on-highlight' : hoverable ? 'hover:bg-hover' : undefined,
        className,
      )}>
      {children}
    </tr>
  );
}

export interface TableCellProps {
  children: ReactNode;
  align?: 'left' | 'right';
  className?: string;
}

export function TableCell({ children, align = 'left', className }: TableCellProps) {
  return (
    <td className={cx('px-cell-x py-cell-y first:pl-cell-edge last:pr-cell-edge', align === 'right' && 'text-right', className)}>
      {children}
    </td>
  );
}
