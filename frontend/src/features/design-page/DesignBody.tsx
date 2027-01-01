import { useState } from 'react';
import type { Design } from '@/domain/designs';
import { currentVersion, textOf } from '@/domain/designText';
import { ClosingNote } from '@/features/design-steps/ClosingNote';
import { DesignSteps } from '@/features/design-steps/DesignSteps';
import { DesignTalk } from '@/features/design-talk/DesignTalk';
import { CriteriaPanel } from '@/features/design-text/CriteriaPanel';
import { DesignDocument } from '@/features/design-text/DesignDocument';
import { DesignVersions, type OpenedPlace } from '@/features/design-versions/DesignVersions';
import { DesignHistory } from '@/features/status-history/DesignHistory';
import { Panel, Tabs } from '@/ui';
import { ApprovalPanel } from './ApprovalPanel';
import { DesignFacts } from './DesignFacts';
import { DesignStory } from './DesignStory';
import { MentionedIn } from './MentionedIn';
import { PlanTab } from './PlanTab';

interface DesignBodyProps {
  design: Design;
  place?: OpenedPlace;
  talk?: 'beside' | 'over';
}

export function DesignBody({ design, place, talk }: DesignBodyProps) {
  const [tab, setTab] = useState<'overview' | 'plan' | 'history' | 'versions'>(place ? 'versions' : 'overview');
  const [talking, setTalking] = useState(false);
  const [comparisons, setComparisons] = useState(0);
  const [shownPlace, setShownPlace] = useState(place);
  const showChanges = () => {
    setShownPlace(undefined);
    setTab('versions');
    setComparisons(comparisons + 1);
  };
  return (
    <div className="space-y-4">
      <DesignFacts design={design} />
      <DesignStory design={design} />
      <DesignSteps design={design} onTalk={() => setTalking(true)} />
      <DesignTalk design={design} open={talking} onOpenChange={setTalking} placed={talk} />
      <ApprovalPanel design={design} onCompare={showChanges} />
      <Tabs
        label="Parts of the design"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'plan', label: 'Plan' },
          { id: 'history', label: 'History', count: design.history.length },
          { id: 'versions', label: 'Versions', count: currentVersion(design) },
        ]}
      />
      {tab === 'versions' ? (
        <DesignVersions key={`${String(currentVersion(design))}-${String(comparisons)}`} design={design} place={shownPlace} />
      ) : null}
      {tab === 'plan' ? <PlanTab design={design} /> : null}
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
          <MentionedIn design={design} />
        </>
      ) : null}
    </div>
  );
}
