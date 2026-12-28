import type { Design } from '@/domain/designs';
import { sectionsOf } from '@/domain/designText';
import { Part } from '@/features/page-part/Part';
import { EmptyState, Panel } from '@/ui';
import { DocumentBody } from './DocumentBody';

export function DesignDocument({ design, text }: { design: Design; text: string }) {
  const sections = sectionsOf(text).filter(({ title }) => title !== 'Acceptance criteria');
  return (
    <Panel as="article" aria-label="Text of the design" padding="md" className="space-y-8">
      {sections.length === 0 ? <EmptyState>Nothing here yet.</EmptyState> : null}
      {sections.map(({ title, body }) =>
        title === null ? (
          <DocumentBody key="intro" design={design}>
            {body}
          </DocumentBody>
        ) : (
          <Part key={title} title={title}>
            <DocumentBody design={design}>{body}</DocumentBody>
          </Part>
        ),
      )}
    </Panel>
  );
}
