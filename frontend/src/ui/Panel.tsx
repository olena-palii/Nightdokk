import type { ComponentPropsWithRef, ReactNode } from 'react';
import { InPageHead, PageHeadTrailing } from './PageFrame';
import { cx } from './cx';

export interface PanelProps extends ComponentPropsWithRef<'div'> {
  children: ReactNode;
  padding?: 'none' | 'sm' | 'md';
}

const PADDING: Record<NonNullable<PanelProps['padding']>, string> = {
  none: '',
  sm: 'p-panel-sm',
  md: 'p-panel',
};

export function Panel({ children, className, padding = 'none', ...props }: PanelProps) {
  return (
    <div {...props} className={cx('border rounded-panel shadow-panel border-border bg-surface-elevated', PADDING[padding], className)}>
      {children}
    </div>
  );
}

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  actionsClassName?: string;
}

export function PageHeader({ title, subtitle, actions, actionsClassName }: PageHeaderProps) {
  return (
    <InPageHead>
      <div className="page-head">
        <div>
          <h1 className="text-style-title">{title}</h1>
          {subtitle && <p className="text-style-caption mt-1">{subtitle}</p>}
        </div>
        {actions ? <div className={cx('page-actions', actionsClassName)}>{actions}</div> : null}
        <PageHeadTrailing />
      </div>
    </InPageHead>
  );
}

export function EmptyState({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx('px-4 py-8 text-center text-style-body text-text-muted', className)}>{children}</p>;
}
