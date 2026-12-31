import type { Ticket } from '@/domain/types';
import { momentLabel } from '@/features/design-parts/labels';
import { VersionBrowser } from '@/features/version-compare/VersionBrowser';
import { EmptyState, Markdown } from '@/ui';

export function TicketVersions({ ticket: { versions = [] }, framed = false }: { ticket: Ticket; framed?: boolean }) {
  if (versions.length === 0) return <EmptyState>No description yet. Every change of it is kept here.</EmptyState>;
  return (
    <VersionBrowser
      key={versions.length}
      framed={framed}
      versions={versions.map(({ text, author, at }, index) => ({ number: index + 1, text, line: `${author} · ${momentLabel(at)}` }))}
      renderText={({ text }) => (
        <div className="text-style-body">{text ? <Markdown keepLines>{text}</Markdown> : 'The description was empty.'}</div>
      )}
    />
  );
}
