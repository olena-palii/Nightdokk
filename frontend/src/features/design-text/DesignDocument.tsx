import { useEffect, useRef } from 'react';
import type { Design } from '@/domain/designs';
import { sectionsOf } from '@/domain/designText';
import { ImageThumbnails } from '@/features/image-thumbnails/ImageThumbnails';
import { Part } from '@/features/page-part/Part';
import { EmptyState, Panel } from '@/ui';
import { DocumentBody } from './DocumentBody';

interface DesignDocumentProps {
  design: Design;
  text: string;
  whole?: boolean;
  marked?: readonly string[];
}

function useMarkedInView(marked: readonly string[]) {
  const text = useRef<HTMLElement>(null);
  const wanted = marked.join('\n');
  useEffect(() => {
    if (wanted) text.current?.querySelector('.marked-line')?.scrollIntoView({ block: 'center' });
  }, [wanted]);
  return text;
}

export function DesignDocument({ design, text, whole = false, marked = [] }: DesignDocumentProps) {
  const sections = sectionsOf(text).filter(({ title }) => whole || title !== 'Acceptance criteria');
  const inView = useMarkedInView(marked);
  return (
    <Panel ref={inView} as="article" aria-label="Text of the design" padding="md" className="space-y-8">
      {sections.length + design.images.length === 0 ? <EmptyState>Nothing here yet.</EmptyState> : null}
      {sections.map(({ title, body }) =>
        title === null ? (
          <DocumentBody key="intro" design={design} marked={marked}>
            {body}
          </DocumentBody>
        ) : (
          <Part key={title} title={title} marked={marked.includes(`## ${title}`)}>
            <DocumentBody design={design} marked={marked}>
              {body}
            </DocumentBody>
          </Part>
        ),
      )}
      <ImageThumbnails images={design.images} />
    </Panel>
  );
}
