import type { ReactNode } from 'react';
import { formatMoment } from '@/domain/format';
import { Panel } from '@/ui';

export interface PostcardProps {
  to: string;
  toColor?: string | undefined;
  captured: Date;
  children: ReactNode;
  actions: ReactNode;
}

export function Postcard({ to, toColor, captured, children, actions }: PostcardProps) {
  return (
    <Panel padding="sm" className="postcard">
      <div className="post-address">
        <strong style={toColor ? { color: toColor } : undefined}>To {to}</strong>
        <time dateTime={captured.toISOString()}>{formatMoment(captured)}</time>
      </div>
      <div className="min-w-0 space-y-2">{children}</div>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-3">{actions}</div>
    </Panel>
  );
}
