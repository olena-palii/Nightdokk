import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { openQuestions, type Design } from '@/domain/designs';
import { currentVersion, textOf } from '@/domain/designText';
import { DesignQuestions } from '@/features/design-questions/DesignQuestions';
import { ClosingNote } from '@/features/design-steps/ClosingNote';
import { DesignSteps } from '@/features/design-steps/DesignSteps';
import { DesignTalk } from '@/features/design-talk/DesignTalk';
import { DoneWhenPanel } from '@/features/design-text/DoneWhenPanel';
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
  questionsAbove?: boolean;
}

type Part = 'overview' | 'questions' | 'plan' | 'history' | 'versions';

function useParts(design: Design, first: Part, questionsAbove: boolean) {
  const [chosen, setTab] = useState<Part>(first);
  const asked = questionsAbove ? 0 : openQuestions(design).length;
  const parts = useRef<HTMLDivElement>(null);
  const past = design.history.length + (design.answers?.length ?? 0);
  const leaveQuestions = (left: number) => {
    if (left > 0) return;
    flushSync(() => setTab('overview'));
    parts.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  };
  return { tab: chosen === 'questions' && asked === 0 ? 'overview' : chosen, setTab, asked, past, parts, leaveQuestions };
}

export function DesignBody({ design, place, talk, questionsAbove = false }: DesignBodyProps) {
  const { tab, setTab, asked, past, parts, leaveQuestions } = useParts(design, place ? 'versions' : 'overview', questionsAbove);
  const [talking, setTalking] = useState(false);
  const [comparisons, setComparisons] = useState(0);
  const [shownPlace, setShownPlace] = useState(place);
  const showChanges = () => {
    setShownPlace(undefined);
    setTab('versions');
    setComparisons(comparisons + 1);
  };
  return (
    <div ref={parts} className="space-y-4">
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
          ...(asked > 0 ? [{ id: 'questions' as const, label: 'Questions', count: asked }] : []),
          { id: 'plan', label: 'Plan' },
          { id: 'history', label: 'History', count: past },
          { id: 'versions', label: 'Versions', count: currentVersion(design) },
        ]}
      />
      {tab === 'versions' ? (
        <DesignVersions key={`${String(currentVersion(design))}-${String(comparisons)}`} design={design} place={shownPlace} />
      ) : null}
      {tab === 'questions' ? <DesignQuestions design={design} onSent={leaveQuestions} /> : null}
      {tab === 'plan' ? <PlanTab design={design} /> : null}
      {tab === 'history' ? (
        <Panel padding="md">
          <DesignHistory design={design} />
        </Panel>
      ) : null}
      {tab === 'overview' ? (
        <>
          <DesignDocument design={design} text={textOf(design)} />
          <DoneWhenPanel design={design} />
          <ClosingNote design={design} />
          <MentionedIn design={design} />
        </>
      ) : null}
    </div>
  );
}
