import { useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { openQuestions, type Design } from '@/domain/designs';
import { partsOf } from '@/domain/designParts';
import { changesSinceApproval, currentVersion, picturesOf, textOf } from '@/domain/designText';
import { DesignQuestions } from '@/features/design-questions/DesignQuestions';
import { useDesignFinished } from '@/features/design-parts/useDesignState';
import { DesignTalk } from '@/features/design-talk/DesignTalk';
import { DoneWhenPanel } from '@/features/design-text/DoneWhenPanel';
import { DesignDocument } from '@/features/design-text/DesignDocument';
import { DesignVersions, type OpenedPlace } from '@/features/design-versions/DesignVersions';
import { Tabs, useMediaQuery } from '@/ui';
import { ApprovalPanel } from './ApprovalPanel';
import { DesignFacts } from './DesignFacts';
import { DesignStory } from './DesignStory';
import { Discussion } from './Discussion';
import { MentionedIn } from './MentionedIn';
import { PlanTab } from '@/features/design-plan/PlanTab';

interface DesignBodyProps {
  design: Design;
  place?: OpenedPlace;
  talk?: 'beside' | 'over';
  questionsAbove?: boolean;
  onStoryPage?: boolean;
}

type Part = 'text' | 'questions' | 'plan' | 'versions';

function useParts(design: Design, first: Part, questionsAbove: boolean) {
  const [chosen, setTab] = useState<Part>(first);
  const finished = useDesignFinished()(design);
  const asked = questionsAbove ? 0 : openQuestions(design, finished).length;
  const parts = useRef<HTMLDivElement>(null);
  const leaveQuestions = (left: number) => {
    if (left > 0) return;
    flushSync(() => setTab('text'));
    parts.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  };
  return { tab: chosen === 'questions' && asked === 0 ? 'text' : chosen, setTab, asked, parts, leaveQuestions };
}

function firstTab(design: Design, place: OpenedPlace | undefined): Part {
  return place || changesSinceApproval(design).length > 0 ? 'versions' : 'text';
}

function usePartPlace(design: Design, parts: RefObject<HTMLDivElement | null>, showOverview: () => void) {
  const phone = useMediaQuery('(max-width: 639px)');
  const [step, setStep] = useState<number | null>(null);
  const goToPart = (title: string) => {
    flushSync(() => {
      showOverview();
      if (step !== null) setStep(partsOf(textOf(design)).findIndex((part) => part.title === title));
    });
    const card = [...(parts.current?.querySelectorAll<HTMLElement>('[data-part]') ?? [])].find((item) => item.dataset.part === title);
    card?.scrollIntoView({ block: 'start' });
    card?.focus({ preventScroll: true });
  };
  return { paging: phone ? { step, setStep } : undefined, paged: phone && step !== null, goToPart };
}

function QuestionsAbove({ design, onPart }: { design: Design; onPart: (title: string) => void }) {
  const finished = useDesignFinished()(design);
  if (openQuestions(design, finished).length === 0) return null;
  return (
    <div className="border-b border-divider pb-4">
      <DesignQuestions design={design} onPart={onPart} />
    </div>
  );
}

export function DesignBody({ design, place, talk, questionsAbove = false, onStoryPage = false }: DesignBodyProps) {
  const { tab, setTab, asked, parts, leaveQuestions } = useParts(design, firstTab(design, place), questionsAbove);
  const { paging, paged, goToPart } = usePartPlace(design, parts, () => setTab('text'));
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
      {questionsAbove ? <QuestionsAbove design={design} onPart={goToPart} /> : null}
      <DesignFacts design={design} onStoryPage={onStoryPage} actions={<Discussion design={design} onTalk={() => setTalking(true)} />} />
      <DesignStory design={design} hidden={onStoryPage} />
      <DesignTalk design={design} open={talking} onOpenChange={setTalking} placed={talk} />
      <ApprovalPanel design={design} onCompare={showChanges} />
      <Tabs
        label="Parts of the design"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'text', label: 'Text' },
          ...(asked > 0 ? [{ id: 'questions' as const, label: 'Questions', count: asked }] : []),
          { id: 'plan', label: 'Plan' },
          { id: 'versions', label: 'Versions', count: currentVersion(design) },
        ]}
      />
      {tab === 'versions' ? (
        <DesignVersions key={`${String(currentVersion(design))}-${String(comparisons)}`} design={design} place={shownPlace} />
      ) : null}
      {tab === 'questions' ? <DesignQuestions design={design} onSent={leaveQuestions} onPart={goToPart} /> : null}
      {tab === 'plan' ? <PlanTab design={design} /> : null}
      {tab === 'text' ? (
        <>
          <DesignDocument text={textOf(design)} pictures={picturesOf(design)} paging={paging} />
          {paged ? null : (
            <>
              <DoneWhenPanel design={design} />
              <MentionedIn design={design} />
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
