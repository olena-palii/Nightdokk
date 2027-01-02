import { useEffect, useRef, type ReactNode } from 'react';
import { closingOf, introOf, isParted, partsOf, type DesignPart } from '@/domain/designParts';
import { sectionBody, type DesignPictures, type TextSection } from '@/domain/designText';
import { Part } from '@/features/page-part/Part';
import { EmptyState, Panel } from '@/ui';
import { DocumentBody } from './DocumentBody';
import { PartsPager, type Paging } from './PartsPager';

interface DesignDocumentProps {
  text: string;
  pictures: DesignPictures;
  whole?: boolean;
  marked?: readonly string[];
  paging?: Paging;
}

interface CardsProps {
  paging: Paging | undefined;
  parts: readonly DesignPart[];
  card: (part: DesignPart) => ReactNode;
  children: (cards: ReactNode) => ReactNode;
}

interface Shared {
  pictures: DesignPictures;
  marked: readonly string[];
}

function useMarkedInView(marked: readonly string[]) {
  const text = useRef<HTMLElement>(null);
  const wanted = marked.join('\n');
  useEffect(() => {
    if (wanted) text.current?.querySelector('.marked-line')?.scrollIntoView({ block: 'center' });
  }, [wanted]);
  return text;
}

function Sections({ sections, pictures, marked }: Shared & { sections: readonly TextSection[] }) {
  if (sections.length === 0) return null;
  return (
    <Panel padding="md" className="space-y-6">
      {sections.map(({ title, body }) =>
        title === null ? (
          <DocumentBody key="intro" pictures={pictures} marked={marked}>
            {body}
          </DocumentBody>
        ) : (
          <Part key={title} title={title} marked={marked.includes(`## ${title}`)}>
            <DocumentBody pictures={pictures} marked={marked}>
              {body}
            </DocumentBody>
          </Part>
        ),
      )}
    </Panel>
  );
}

function PartCard({ part, parted, pictures, marked }: Shared & { part: DesignPart; parted: boolean }) {
  const heading = `${parted ? '###' : '##'} ${part.title}`;
  return (
    <div data-part={part.title} tabIndex={-1} className="scroll-mt-4 rounded-control">
      <Panel padding="md">
        <Part title={part.title} marked={marked.includes(heading)}>
          <DocumentBody pictures={pictures} marked={marked}>
            {part.body}
          </DocumentBody>
        </Part>
      </Panel>
    </div>
  );
}

function Cards({ paging, parts, card, children }: CardsProps) {
  const pages = paging && (paging.step !== null ? parts.length > 0 : parts.length > 1);
  const pager = pages ? <PartsPager parts={parts} paging={paging} card={card} /> : null;
  if (pages && paging.step !== null) return pager;
  return (
    <>
      {pager}
      {children(parts.map(card))}
    </>
  );
}

export function DesignDocument({ text, pictures, whole = false, marked = [], paging }: DesignDocumentProps) {
  const inView = useMarkedInView(marked);
  const parts = partsOf(text);
  const parted = isParted(text);
  const done = whole ? sectionBody(text, 'Done when') : '';
  const intro = introOf(text);
  const closing = [...closingOf(text), ...(done === '' ? [] : [{ title: 'Done when', body: done }])];
  const card = (part: DesignPart) => <PartCard key={part.title} part={part} parted={parted} pictures={pictures} marked={marked} />;
  return (
    <article ref={inView} aria-label="Text of the design" className="space-y-4">
      {intro.length + parts.length + closing.length === 0 ? (
        <Panel padding="md">
          <EmptyState>Nothing here yet.</EmptyState>
        </Panel>
      ) : null}
      <Cards paging={paging} parts={parts} card={card}>
        {(cards) => (
          <>
            <Sections sections={intro} pictures={pictures} marked={marked} />
            {cards}
            <Sections sections={closing} pictures={pictures} marked={marked} />
          </>
        )}
      </Cards>
    </article>
  );
}
