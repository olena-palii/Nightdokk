import { isClosed, type Design } from '@/domain/designs';
import { CLOSING_LABELS } from '@/features/design-parts/labels';
import { Part } from '@/features/page-part/Part';
import { Markdown, Panel } from '@/ui';

export function ClosingNote({ design }: { design: Design }) {
  if (!design.closing || !isClosed(design)) return null;
  const { text } = design.closing;
  return (
    <Panel padding="md" className="text-style-body">
      <Part title={design.status === 'cancelled' ? CLOSING_LABELS.cancelled : CLOSING_LABELS.implemented}>
        <Markdown>{text}</Markdown>
      </Part>
    </Panel>
  );
}
