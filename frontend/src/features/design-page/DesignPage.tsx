import { useState } from 'react';
import { isClosed, type Design } from '@/domain/designs';
import { currentVersion, textOf } from '@/domain/designText';
import { ClosingNote } from '@/features/design-steps/ClosingNote';
import { DesignSteps } from '@/features/design-steps/DesignSteps';
import { DesignTalk } from '@/features/design-talk/DesignTalk';
import { CriteriaPanel } from '@/features/design-text/CriteriaPanel';
import { DesignDocument } from '@/features/design-text/DesignDocument';
import { DesignVersions, type OpenedPlace } from '@/features/design-versions/DesignVersions';
import { DesignHistory } from '@/features/status-history/DesignHistory';
import { BackRow, PageHeader, Panel, Tabs } from '@/ui';
import { ApprovalPanel } from './ApprovalPanel';
import { CoveragePanel } from './CoveragePanel';
import { DesignFacts } from './DesignFacts';
import { DesignManagerField } from './DesignManagerField';
import { DesignPlaceField } from './DesignPlaceField';
import { PlanPanel } from './PlanPanel';

interface DesignPageProps {
  design: Design;
  place?: OpenedPlace;
  backLabel: string;
  onBack: () => void;
}

export function DesignPage({ design, place, backLabel, onBack }: DesignPageProps) {
  const [tab, setTab] = useState<'overview' | 'history' | 'versions'>(place ? 'versions' : 'overview');
  const [talking, setTalking] = useState(false);
  const [comparisons, setComparisons] = useState(0);
  const [shownPlace, setShownPlace] = useState(place);
  const showChanges = () => {
    setShownPlace(undefined);
    setTab('versions');
    setComparisons(comparisons + 1);
  };
  return (
    <section aria-label={design.title} className="space-y-4">
      <BackRow destination={backLabel} onBack={onBack} />
      <PageHeader title={design.title} />
      <DesignFacts design={design} />
      <DesignManagerField key={`manager-${String(isClosed(design))}`} design={design} />
      <DesignPlaceField key={isClosed(design) ? 'closed' : 'open'} design={design} />
      <DesignSteps design={design} onTalk={() => setTalking(true)} />
      <DesignTalk design={design} open={talking} onOpenChange={setTalking} />
      <ApprovalPanel design={design} onCompare={showChanges} />
      <Tabs
        label="Parts of the design"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'history', label: 'History', count: design.history.length },
          { id: 'versions', label: 'Versions', count: currentVersion(design) },
        ]}
      />
      {tab === 'versions' ? (
        <DesignVersions key={`${String(currentVersion(design))}-${String(comparisons)}`} design={design} place={shownPlace} />
      ) : null}
      {tab === 'history' ? (
        <Panel padding="md">
          <DesignHistory design={design} />
        </Panel>
      ) : null}
      {tab === 'overview' ? (
        <>
          <DesignDocument design={design} text={textOf(design)} />
          <CriteriaPanel design={design} />
          <ClosingNote design={design} />
          <CoveragePanel design={design} />
          <PlanPanel design={design} />
        </>
      ) : null}
    </section>
  );
}
