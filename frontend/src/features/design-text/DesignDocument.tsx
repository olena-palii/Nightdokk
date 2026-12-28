import { sectionsOf } from '@/domain/designText';
import { Part } from '@/features/page-part/Part';
import { EmptyState, Markdown, Panel } from '@/ui';

export function DesignDocument({ text }: { text: string }) {
  const sections = sectionsOf(text);
  return (
    <Panel as="article" aria-label="Text of the design" padding="md" className="space-y-8 text-style-body">
      {sections.length === 0 ? <EmptyState>Nothing here yet.</EmptyState> : null}
      {sections.map(({ title, body }) =>
        title === null ? (
          <Markdown key="intro">{body}</Markdown>
        ) : (
          <Part key={title} title={title}>
            <Markdown>{body}</Markdown>
          </Part>
        ),
      )}
    </Panel>
  );
}
