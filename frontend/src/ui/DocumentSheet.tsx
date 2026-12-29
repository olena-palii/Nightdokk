import { FileText } from 'lucide-react';
import type { ReactNode } from 'react';
import { Markdown, type RenderLink } from './Markdown';
import { Panel } from './Panel';

export interface DocumentSheetProps {
  fileName: string;
  note?: string;
  actions?: ReactNode;
  children: ReactNode;
}

export function DocumentSheet({ fileName, note, actions, children }: DocumentSheetProps) {
  return (
    <Panel as="article" aria-label={fileName} className="overflow-hidden">
      <header className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 border-b border-divider bg-surface-muted px-4 py-2">
        <span className="flex min-w-0 items-center gap-2">
          <FileText size={16} aria-hidden className="shrink-0 text-text-muted" />
          <span className="min-w-0 text-style-code wrap-anywhere text-heading">{fileName}</span>
        </span>
        {note ? <span className="text-style-caption">{note}</span> : null}
        {actions ? <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div> : null}
      </header>
      {children}
    </Panel>
  );
}

export function DocumentText({ children, renderLink }: { children: string; renderLink?: RenderLink }) {
  return (
    <div className="px-5 py-6 sm:px-8 sm:py-8">
      <div className="document-text text-style-body">
        <Markdown renderLink={renderLink}>{children}</Markdown>
      </div>
    </div>
  );
}
