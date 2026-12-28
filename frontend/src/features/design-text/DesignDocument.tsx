import type { Design } from '@/domain/designs';
import { sectionsOf } from '@/domain/designText';
import { ImageThumbnails } from '@/features/image-thumbnails/ImageThumbnails';
import { Part } from '@/features/page-part/Part';
import { EmptyState, Panel } from '@/ui';
import { DocumentBody } from './DocumentBody';

export function DesignDocument({ design, text, whole = false }: { design: Design; text: string; whole?: boolean }) {
  const sections = sectionsOf(text).filter(({ title }) => whole || title !== 'Acceptance criteria');
  return (
    <Panel as="article" aria-label="Text of the design" padding="md" className="space-y-8">
      {sections.length + design.images.length === 0 ? <EmptyState>Nothing here yet.</EmptyState> : null}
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
      <ImageThumbnails images={design.images} />
    </Panel>
  );
}
