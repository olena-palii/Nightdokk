import type { Design } from '@/domain/designs';
import { textOf } from '@/domain/designText';
import { ClosingNote } from '@/features/design-steps/ClosingNote';
import { DesignDocument } from '@/features/design-text/DesignDocument';
import { BackRow, PageHeader } from '@/ui';
import { DesignFacts } from './DesignFacts';

interface DesignPageProps {
  design: Design;
  backLabel: string;
  onBack: () => void;
}

export function DesignPage({ design, backLabel, onBack }: DesignPageProps) {
  return (
    <section aria-label={design.title} className="space-y-4">
      <BackRow destination={backLabel} onBack={onBack} />
      <PageHeader title={design.title} />
      <DesignFacts design={design} />
      <DesignDocument text={textOf(design)} />
      <ClosingNote design={design} />
    </section>
  );
}
