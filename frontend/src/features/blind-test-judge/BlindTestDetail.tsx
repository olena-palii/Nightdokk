import { Columns4, EyeOff, Rows3 } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { BlindOptionKey, BlindRound, BlindTest } from '@/features/blind-test-data/blindTestTypes';
import { BlindOptionCard } from '@/features/blind-test-option/BlindOptionCard';
import { VerdictPanel } from '@/features/blind-test-verdict/VerdictPanel';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { BackButton, Button, Meter, Panel, Tabs, cx } from '@/ui';
import { BlindTestStatusBadge } from './BlindTestStatusBadge';
import { JudgingFooter } from './JudgingFooter';

function splitGridClass(optionCount: number, stacked: boolean): string {
  if (stacked) return 'mx-auto grid max-w-4xl grid-cols-1 gap-3';
  if (optionCount === 4) return 'grid grid-cols-1 gap-3 @2xl:grid-cols-2 @min-[72rem]:grid-cols-4';
  if (optionCount === 3) return 'grid grid-cols-1 gap-3 @4xl:grid-cols-3';
  return 'grid grid-cols-1 gap-3 @2xl:grid-cols-2';
}

function RunningProgress({ test, onComplete }: { test: BlindTest; onComplete?: () => void }) {
  const doneRounds = test.rounds.filter((r) => r.status === 'done').length;
  return (
    <Panel padding="md" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-style-heading">Waiting for all rounds to finish</h2>
        {onComplete ? (
          <Button size="sm" variant="primary" onClick={onComplete}>
            Complete all rounds
          </Button>
        ) : null}
      </div>
      <div className="space-y-2">
        <div className="flex justify-between text-style-caption tabular-nums">
          <span>
            {doneRounds} of {test.totalRounds} rounds complete
          </span>
          <span>{test.totalRounds - doneRounds} running</span>
        </div>
        <Meter label="Rounds complete" value={(100 * doneRounds) / test.totalRounds} />
      </div>
      <ol className="divide-y divide-divider border rounded-panel border-border bg-surface-muted">
        {test.rounds.map((round) => (
          <li key={round.roundNumber} className="flex items-start justify-between gap-3 px-3.5 py-3">
            <span className="text-style-label text-heading">Round {round.roundNumber}</span>
            <BlindTestStatusBadge status={round.status} />
          </li>
        ))}
      </ol>
      <p className="text-style-caption">
        To inspect the {test.variants.length * test.totalRounds} runs live, enable Blind tests under Agents → Sources.
      </p>
    </Panel>
  );
}

type ActiveTab = 'result' | number;

function useSelectedTabInView(bar: RefObject<HTMLDivElement | null>, selected: ActiveTab) {
  useLayoutEffect(() => {
    const tab = bar.current?.querySelector('[aria-selected="true"]');
    const strip = tab?.parentElement;
    if (!tab || !strip) return;
    const [inner, outer] = [tab.getBoundingClientRect(), strip.getBoundingClientRect()];
    strip.scrollLeft += Math.min(0, inner.left - outer.left) + Math.max(0, inner.right - outer.right);
  }, [bar, selected]);
}

function RoundSelectorBar({
  test,
  active,
  onSelect,
  stacked,
  onToggleStacked,
}: {
  test: BlindTest;
  active: ActiveTab;
  onSelect: (tab: ActiveTab) => void;
  stacked: boolean;
  onToggleStacked: () => void;
}) {
  const rounds = test.rounds.map(({ roundNumber, pickedOption }) => ({
    id: String(roundNumber),
    label: `Round ${String(roundNumber)}${pickedOption ? ` · ${pickedOption}` : ''}`,
  }));
  const bar = useRef<HTMLDivElement>(null);
  useSelectedTabInView(bar, active);
  return (
    <div
      ref={bar}
      className="flex min-w-0 shrink-0 items-center justify-between gap-2 border-b border-divider [@media(max-height:30rem)]:max-w-[55%]">
      <Tabs
        label="Blind test rounds"
        className="min-w-0 flex-1 border-b-0!"
        tabs={test.status === 'completed' ? [{ id: 'result', label: 'Result' }, ...rounds] : rounds}
        value={String(active)}
        onChange={(id) => onSelect(id === 'result' ? 'result' : Number(id))}
      />
      {active === 'result' ? null : (
        <Button size="sm" variant="secondary" className="max-md:hidden [@media(max-height:30rem)]:hidden" onClick={onToggleStacked}>
          {stacked ? <Columns4 size={14} aria-hidden /> : <Rows3 size={14} aria-hidden />}
          {stacked ? 'Split view' : 'One by one'}
        </Button>
      )}
    </div>
  );
}

function DetailHeader({ test, backLabel, onBack }: { test: BlindTest; backLabel: string; onBack: () => void }) {
  return (
    <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 [@media(max-height:30rem)]:flex-1 [@media(max-height:30rem)]:flex-nowrap">
      <div className="w-full shrink-0 [@media(max-height:30rem)]:w-auto">
        <BackButton destination={backLabel} onBack={onBack} />
      </div>
      <h1 className="line-clamp-2 min-w-0 text-style-title [@media(max-height:30rem)]:line-clamp-1">{test.title}</h1>
      <span className="max-md:hidden [@media(max-height:30rem)]:hidden">
        <ProjectLabel projectId={test.projectId} />
      </span>
      <span className={cx(test.status === 'running' ? null : '[@media(max-height:30rem)]:hidden')}>
        <BlindTestStatusBadge status={test.status} />
      </span>
      <span className="ml-auto text-style-caption text-text-muted max-md:hidden [@media(max-height:30rem)]:hidden">
        {test.variants.length} versions · {test.totalRounds} rounds
      </span>
    </div>
  );
}

const OWN_TASKS = 'Each round has its own task.';

function RoundHeading({ round, task, blind }: { round: BlindRound; task: string | null; blind: boolean }) {
  const [open, setOpen] = useState(false);
  const repeatsTask = task === null || round.prompt === `Round ${String(round.roundNumber)} — ${task}`;
  const folded = blind && !open;
  return (
    <div className="space-y-1">
      <div className="flex items-start justify-between gap-2">
        <h2 className={cx('min-w-0 text-style-heading whitespace-pre-wrap', folded && '[@media(max-height:30rem)]:line-clamp-1')}>
          {round.prompt}
        </h2>
        {blind ? (
          <span className="hidden shrink-0 [@media(max-height:30rem)]:block">
            <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? 'Hide task' : 'Show task'}
            </Button>
          </span>
        ) : null}
      </div>
      {repeatsTask ? null : <p className={cx('text-style-caption', folded && '[@media(max-height:30rem)]:hidden')}>{task}</p>}
      {blind ? (
        <p
          className={cx(
            'inline-flex items-center gap-1.5 text-style-caption text-text-muted',
            folded && '[@media(max-height:30rem)]:hidden',
          )}>
          <EyeOff size={12} aria-hidden />
          The letters are shuffled every round. Pick the result you would merge.
        </p>
      ) : null}
    </div>
  );
}

function SavedNote({ round }: { round: BlindRound }) {
  if (!round.note) return null;
  return (
    <Panel padding="sm" className="text-style-body text-text-secondary">
      <span className="font-medium text-heading">Your note:</span> {round.note}
    </Panel>
  );
}

function usePickKeys(round: BlindRound | undefined, enabled: boolean, onPick: (roundNumber: number, option: BlindOptionKey) => void) {
  useEffect(() => {
    if (!enabled || !round) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      const option = round.options.find((item) => item.optionKey.toLowerCase() === event.key.toLowerCase());
      if (option) onPick(round.roundNumber, option.optionKey);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [round, enabled, onPick]);
}

export interface BlindTestDetailActions {
  onBack: () => void;
  onComplete?: () => void;
  onPick: (roundNumber: number, option: BlindOptionKey) => void;
  onNote: (roundNumber: number, note: string) => void;
  onFinish: () => void;
  onRepeat: (rounds: number) => void;
  onOpenStages: () => void;
}

export function BlindTestDetail({ test, backLabel, actions }: { test: BlindTest; backLabel: string; actions: BlindTestDetailActions }) {
  const { onBack, onComplete, onPick, onNote, onFinish, onRepeat, onOpenStages } = actions;
  const completed = test.status === 'completed';
  const judging = test.status === 'ready';
  const [active, setActive] = useState<ActiveTab>(() =>
    completed ? 'result' : (test.rounds.find((item) => item.pickedOption === null)?.roundNumber ?? 1),
  );
  const [stacked, setStacked] = useState(false);
  const [revealed, setRevealed] = useState(completed);

  const round = test.rounds.find((r) => r.roundNumber === active);
  usePickKeys(round, judging, onPick);
  const showConfigs = completed && revealed;
  const variantOf = (variantId: string) => {
    const variant = test.variants.find((item) => item.id === variantId);
    if (!variant) throw new Error(`${test.title} has no version ${variantId}`);
    return variant;
  };

  return (
    <section
      aria-label={test.title}
      data-judging={judging}
      className={cx(
        'flex flex-col gap-3 sm:h-full [overflow-wrap:anywhere] [@media(max-height:30rem)]:gap-1',
        test.status === 'running' && 'mx-auto max-w-6xl',
      )}>
      <div className="flex shrink-0 flex-col gap-3 [@media(max-height:30rem)]:flex-row [@media(max-height:30rem)]:items-end">
        <DetailHeader test={test} backLabel={backLabel} onBack={onBack} />
        {test.status === 'running' ? null : (
          <RoundSelectorBar
            test={test}
            active={active}
            onSelect={setActive}
            stacked={stacked}
            onToggleStacked={() => setStacked((prev) => !prev)}
          />
        )}
      </div>

      {test.status === 'running' ? (
        <div className="min-h-0 space-y-4 pb-16 sm:overflow-y-auto">
          <p className="text-style-body text-text-secondary">{test.taskPrompt ?? OWN_TASKS}</p>
          <RunningProgress test={test} onComplete={onComplete} />
        </div>
      ) : (
        <>
          <div
            key={`${test.status}-${String(active)}`}
            className="@container min-h-0 space-y-3 p-0.5 pb-16 sm:flex-1 sm:overflow-y-auto [@media(max-height:30rem)]:space-y-1 [@media(max-height:30rem)]:pb-2">
            {round ? (
              <>
                <RoundHeading round={round} task={test.taskPrompt} blind={judging} />
                <div className={splitGridClass(round.options.length, stacked)}>
                  {round.options.map((option) => (
                    <BlindOptionCard
                      key={option.optionKey}
                      option={option}
                      variant={variantOf(option.variantId)}
                      picked={round.pickedOption === option.optionKey}
                      judging={judging}
                      revealed={showConfigs}
                      onPick={() => onPick(round.roundNumber, option.optionKey)}
                    />
                  ))}
                </div>
                {completed ? <SavedNote round={round} /> : null}
              </>
            ) : (
              <VerdictPanel
                test={test}
                revealed={revealed}
                onReveal={() => setRevealed(true)}
                onOpenRound={setActive}
                onRepeat={onRepeat}
                onOpenStages={onOpenStages}
              />
            )}
          </div>
          {judging && round ? (
            <JudgingFooter
              round={round}
              rounds={test.rounds}
              onPick={(option) => onPick(round.roundNumber, option)}
              onNote={(note) => onNote(round.roundNumber, note)}
              onOpenRound={setActive}
              onFinish={() => {
                onFinish();
                setActive('result');
              }}
            />
          ) : null}
        </>
      )}
    </section>
  );
}
