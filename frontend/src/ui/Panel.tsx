import { useId, type ComponentPropsWithRef, type ElementType, type ReactNode } from 'react';
import { InPageHead, PageHeadTrailing } from './PageFrame';
import { cx } from './cx';

export type PanelKind = 'card' | 'selected' | 'question' | 'message';
type PanelPadding = 'none' | 'sm' | 'md';

export type PanelProps<Tag extends ElementType = 'div'> = Omit<ComponentPropsWithRef<Tag>, 'as' | 'kind' | 'padding'> & {
  as?: Tag;
  kind?: PanelKind;
  padding?: PanelPadding;
  className?: string;
};

const KINDS: Record<PanelKind, string> = {
  card: 'panel-card',
  selected: 'panel-selected',
  question: 'panel-question',
  message: 'panel-message',
};

const PADDING: Record<PanelPadding, string> = {
  none: '',
  sm: 'p-panel-sm',
  md: 'p-panel',
};

export function Panel<Tag extends ElementType = 'div'>({ as, kind = 'card', padding = 'none', className, ...props }: PanelProps<Tag>) {
  const Element: ElementType = as ?? 'div';
  return <Element {...props} className={cx(KINDS[kind], PADDING[padding], className)} />;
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

export function TitledPanel({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <Panel>
        <div className="flex items-baseline justify-between gap-3 border-b border-divider px-4 py-3">
          <h2 id={headingId} className="text-style-heading">
            {title}
          </h2>
          {aside}
        </div>
        {children}
      </Panel>
    </section>
  );
}

export function EmptyState({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx('px-4 py-8 text-center text-style-body text-text-muted', className)}>{children}</p>;
}
