import { Plus, Trophy } from 'lucide-react';
import { CONFIDENCE_LABELS } from '@/domain/blindConfidence';
import type { BlindTest, CreateBlindTestInput } from '@/features/blind-test-data/blindTestTypes';
import { BlindTestCreatePage } from '@/features/blind-test-form/BlindTestCreatePage';
import { BlindTestDetail } from '@/features/blind-test-judge/BlindTestDetail';
import { BlindTestStatusBadge } from '@/features/blind-test-judge/BlindTestStatusBadge';
import { standings, verdictOf, type Verdict } from '@/features/blind-test-verdict/verdict';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { Button, cx, EmptyState, focusRing, Meter, PageHeader, Panel } from '@/ui';
import { useBlindTestsStore } from '@/store/blindTests';
import { useDemoControls } from '@/store/demo';
import { useProjectsStore } from '@/store/projects';

const STATUS_ACTION = {
  ready: 'Start judging',
  running: 'View progress',
  completed: 'Review results',
};

const STATUS_ORDER: Record<BlindTest['status'], number> = { ready: 0, running: 1, completed: 2 };

function resultLine(verdict: Verdict, rounds: number): string {
  if (verdict.kind === 'tie') return `No winner: ${verdict.leaders.map((row) => row.name).join(' and ')} tied`;
  return `${verdict.winner.name} won ${String(verdict.winner.wins)} of ${String(rounds)} rounds, ${CONFIDENCE_LABELS[verdict.confidence].toLowerCase()}`;
}

function CardProgress({ test }: { test: BlindTest }) {
  if (test.status === 'completed') {
    return (
      <p className="flex items-center gap-1.5 text-style-label text-heading">
        <Trophy size={14} aria-hidden className="shrink-0" />
        {resultLine(verdictOf(standings(test), test.rounds.length), test.rounds.length)}
      </p>
    );
  }
  const running = test.status === 'running';
  const count = test.rounds.filter((round) => (running ? round.status === 'done' : round.pickedOption !== null)).length;
  return (
    <div className="flex max-w-md items-center gap-2 text-style-caption tabular-nums">
      <Meter
        label={running ? 'Rounds finished' : 'Rounds judged'}
        tone={running ? 'accent' : 'warn'}
        value={(100 * count) / test.totalRounds}
      />
      <span className="shrink-0">
        {count} of {test.totalRounds} rounds {running ? 'finished' : 'judged'}
      </span>
    </div>
  );
}

function BlindTestCard({ test, onOpen }: { test: BlindTest; onOpen: () => void }) {
  return (
    <Panel padding="md" className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpen}
            className={cx('cursor-pointer text-left text-style-heading text-heading hover:underline', focusRing)}>
            {test.title}
          </button>
          <BlindTestStatusBadge status={test.status} />
          <ProjectLabel projectId={test.projectId} />
        </div>
        <p className="text-style-caption text-text-secondary">{test.taskPrompt ?? 'Each round has its own task.'}</p>
        <CardProgress test={test} />
        <p className="text-style-caption text-text-faint tabular-nums">
          {test.variants.length} versions · {test.totalRounds} rounds · {test.createdAt}
        </p>
      </div>
      <Button size="sm" variant={test.status === 'ready' ? 'primary' : 'secondary'} onClick={onOpen}>
        {STATUS_ACTION[test.status]}
      </Button>
    </Panel>
  );
}

const STEPS = [
  { title: 'Set up', text: 'Give one task to two to four versions: models, agents or orchestrator profiles.' },
  { title: 'Judge blind', text: 'Each round shows the results as A to D in shuffled order. You pick the one you would merge.' },
  { title: 'See who won', text: 'The names come back with the score, how sure it is, and what each version cost.' },
];

function Intro({ onNewTest }: { onNewTest: () => void }) {
  return (
    <>
      <PageHeader
        title="Blind test"
        subtitle="Find out which setup really does the better work, without the name of the model swaying you. Use it before you change a default model, an effort level or a profile."
        actions={
          <Button size="sm" variant="primary" onClick={onNewTest}>
            <Plus size={14} aria-hidden />
            New blind test
          </Button>
        }
      />
      <ol aria-label="How a blind test works" className="grid gap-2 sm:grid-cols-3">
        {STEPS.map((step, index) => (
          <li key={step.title} className="flex gap-2.5 border rounded-panel border-border bg-surface-muted px-3 py-2">
            <span className="text-style-title tabular-nums text-text-faint">{index + 1}</span>
            <span className="text-style-caption">
              <strong className="block text-style-label text-heading">{step.title}</strong>
              {step.text}
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

function repeatInput(test: BlindTest, totalRounds: number): CreateBlindTestInput {
  const prompts = test.rounds.map((round) => round.prompt.replace(/^Round \d+ — /, ''));
  return {
    title: `${test.title} · ${String(totalRounds)} rounds`,
    task:
      test.taskPrompt === null
        ? { kind: 'per_round', prompts: Array.from({ length: totalRounds }, (_, index) => prompts[index % prompts.length] ?? '') }
        : { kind: 'shared', prompt: test.taskPrompt },
    projectId: test.projectId,
    totalRounds,
    variants: test.variants,
  };
}

export function BlindTestsView({
  view,
  backLabel,
  onBack,
  onNewTest,
  onOpenTest,
  onOpenStages,
}: {
  view: 'list' | 'new' | { testId: string };
  backLabel: string;
  onBack: () => void;
  onNewTest: () => void;
  onOpenTest: (id: string) => void;
  onOpenStages: () => void;
}) {
  const { isProjectVisible } = useProjectsStore();
  const { blindTests: tests, createBlindTest, pickBlindOption, setBlindRoundNote, saveBlindJudging } = useBlindTestsStore();
  const demo = useDemoControls();

  if (view === 'new') {
    return <BlindTestCreatePage backLabel={backLabel} onCancel={onBack} onCreate={(input) => onOpenTest(createBlindTest(input))} />;
  }

  if (view !== 'list') {
    const { testId } = view;
    const selected = tests.find((t) => t.id === testId);
    if (!selected) {
      return (
        <section aria-label="Blind test" className="space-y-4">
          <EmptyState>No blind test with id “{testId}”.</EmptyState>
        </section>
      );
    }
    return (
      <BlindTestDetail
        key={selected.id}
        test={selected}
        backLabel={backLabel}
        actions={{
          onBack,
          onComplete: demo ? () => demo.completeBlindRounds(selected.id) : undefined,
          onPick: (roundNumber, option) => pickBlindOption(selected.id, roundNumber, option),
          onNote: (roundNumber, note) => setBlindRoundNote(selected.id, roundNumber, note),
          onFinish: () => saveBlindJudging(selected.id),
          onRepeat: (rounds) => onOpenTest(createBlindTest(repeatInput(selected, rounds))),
          onOpenStages,
        }}
      />
    );
  }

  const visible = tests.filter((t) => isProjectVisible(t.projectId)).sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);

  return (
    <section aria-label="Blind test" className="space-y-4">
      <Intro onNewTest={onNewTest} />

      {visible.length === 0 ? (
        <EmptyState>No blind tests for the selected project yet.</EmptyState>
      ) : (
        <div className="space-y-3">
          {visible.map((test) => (
            <BlindTestCard key={test.id} test={test} onOpen={() => onOpenTest(test.id)} />
          ))}
        </div>
      )}
    </section>
  );
}
