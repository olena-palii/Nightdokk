import { isClosed, type Design } from '@/domain/designs';
import { picturesOf } from '@/domain/designText';
import { CLOSING_LABELS } from '@/features/design-parts/labels';
import { DocumentBody } from '@/features/design-text/DocumentBody';
import { Part } from '@/features/page-part/Part';
import { Panel } from '@/ui';

export function ClosingNote({ design }: { design: Design }) {
  if (!design.closing || !isClosed(design)) return null;
  const { text } = design.closing;
  return (
    <Panel padding="md">
      <Part title={design.status === 'cancelled' ? CLOSING_LABELS.cancelled : CLOSING_LABELS.implemented}>
        <DocumentBody pictures={picturesOf(design)}>{text}</DocumentBody>
      </Part>
    </Panel>
  );
}
