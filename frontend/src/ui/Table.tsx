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
    <thead className={sticky ? 'sticky top-0 z-(--layer-sticky) bg-surface-muted' : undefined}>
      <tr className={cx('bg-surface-muted', className)}>{children}</tr>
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
    <th scope="col" className={cx('px-3 py-1.5 text-style-overline first:pl-4 last:pr-4', align === 'right' && 'text-right', className)}>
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
        onClick && 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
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
  return <td className={cx('px-3 py-2 first:pl-4 last:pr-4', align === 'right' && 'text-right', className)}>{children}</td>;
}
