import type { Design } from '@/domain/designs';
import type { OpenedPlace } from '@/features/design-versions/DesignVersions';
import { BackRow, PageHeader } from '@/ui';
import { DesignBody } from './DesignBody';

interface DesignPageProps {
  design: Design;
  place?: OpenedPlace;
  backLabel: string;
  onBack: () => void;
}

export function DesignPage({ design, place, backLabel, onBack }: DesignPageProps) {
  return (
    <section aria-label={design.title} className="space-y-4">
      <BackRow destination={backLabel} onBack={onBack} />
      <PageHeader title={design.title} />
      <DesignBody design={design} place={place} />
    </section>
  );
}
