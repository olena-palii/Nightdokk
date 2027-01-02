import { EyeOff, RotateCw, Trophy } from 'lucide-react';
import { CONFIDENCE_LABELS, oddsText, roundsForClearSweep, type Confidence } from '@/domain/blindConfidence';
import { formatElapsed, formatTokens } from '@/domain/format';
import { runModels } from '@/domain/types';
import { ProviderLabel } from '@/features/ai-limits/ProviderLabel';
import type { BlindTest } from '@/features/blind-test-data/blindTestTypes';
import { workSettings } from '@/features/orchestrator-profiles/profiles';
import { Badge, Button, Panel, cx, focusRing, type StatusTone } from '@/ui';
import { useProfilesStore } from '@/store/profiles';
import { winnerAction } from './winnerAction';
import { useProjectsStore } from '@/store/projects';
import { standings, verdictOf, type Standing, type Verdict } from './verdict';

const CONFIDENCE_TONES: Record<Confidence, StatusTone> = { clear: 'done', likely: 'review', unsure: 'attention' };

function plural(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? '' : 's'}`;
}

function RoundMarks({ row, onOpenRound }: { row: Standing; onOpenRound: (roundNumber: number) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {row.marks.map((mark) => (
        <button
          key={mark.roundNumber}
          type="button"
          onClick={() => onOpenRound(mark.roundNumber)}
          aria-label={`Round ${String(mark.roundNumber)}: shown as option ${mark.optionKey}, ${mark.won ? 'picked' : 'not picked'}`}
          className={cx(
            'flex h-8 w-8 cursor-pointer flex-col items-center justify-center border rounded-badge text-style-caption leading-none',
            mark.won ? 'border-primary bg-primary font-semibold text-on-primary' : 'border-border bg-surface-muted text-text-faint',
            focusRing,
          )}>
          {mark.optionKey}
        </button>
      ))}
    </div>
  );
}

function VersionIdentity({ row, revealed, rank }: { row: Standing; revealed: boolean; rank: number }) {
  if (!revealed) return <span className="text-style-label text-heading">Hidden version {rank}</span>;
  const { variant } = row;
  const settings = variant.kind === 'job' ? variant : workSettings(variant.profile);
  return (
    <div className="min-w-0 space-y-0.5">
      <p className="text-style-label text-heading">{row.name}</p>
      <p className="flex flex-wrap items-center gap-x-1.5 text-style-caption text-text-muted">
        {settings.model === 'default' ? null : <ProviderLabel provider={runModels[settings.model].provider} />}
        <span>{variant.kind === 'job' ? 'Agent' : 'Run'}</span>
        <span aria-hidden>·</span>
        <span>{settings.agent}</span>
        {settings.skills.length > 0 ? (
          <>
            <span aria-hidden>·</span>
            <span>{settings.skills.join(', ')}</span>
          </>
        ) : null}
      </p>
    </div>
  );
}

function StandingsList({
  rows,
  rounds,
  revealed,
  onOpenRound,
}: {
  rows: readonly Standing[];
  rounds: number;
  revealed: boolean;
  onOpenRound: (roundNumber: number) => void;
}) {
  const cheapest = Math.min(...rows.map((row) => row.avgTokens));
  return (
    <Panel as="ol" aria-label="Standings" className="divide-y divide-divider bg-transparent">
      {rows.map((row, index) => (
        <li
          key={row.variant.id}
          className="grid grid-cols-[1.5rem_1fr] items-center gap-x-3 gap-y-2 px-3 py-2.5 @2xl:grid-cols-[1.5rem_minmax(0,1fr)_auto_4rem] @4xl:grid-cols-[1.5rem_minmax(0,1fr)_auto_4rem_17rem]">
          <span className="text-style-heading tabular-nums text-text-faint">{index + 1}</span>
          <VersionIdentity row={row} revealed={revealed} rank={index + 1} />
          <div className="col-start-2 @2xl:col-start-auto">
            <RoundMarks row={row} onOpenRound={onOpenRound} />
          </div>
          <span className="col-start-2 text-style-label tabular-nums text-heading @2xl:col-start-auto">
            {row.wins} of {rounds}
          </span>
          <span className="col-start-2 text-style-caption tabular-nums text-text-muted @4xl:col-start-auto @4xl:text-right">
            {formatTokens(row.avgTokens)} tokens · {formatElapsed(row.avgSec)}
            {revealed && row.avgTokens > cheapest * 1.05 ? ` · ${(row.avgTokens / cheapest).toFixed(1)}× the cheapest` : ''}
          </span>
        </li>
      ))}
    </Panel>
  );
}

function Headline({ verdict, rounds }: { verdict: Verdict; rounds: number }) {
  if (verdict.kind === 'tie') {
    return (
      <div className="space-y-1">
        <p className="text-style-overline">No winner</p>
        <h2 className="text-style-title">{verdict.leaders.map((row) => row.name).join(' and ')} tied</h2>
        <p className="text-style-body text-text-secondary">
          Each won {plural(verdict.leaders[0]?.wins ?? 0, 'round')} of {rounds}. More rounds can separate them.
        </p>
      </div>
    );
  }
  const { winner, runnerUp, luck, confidence } = verdict;
  const lead = winner.wins - runnerUp.wins;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-style-overline">
          <Trophy size={14} aria-hidden />
          Winner
        </span>
        <Badge tone={CONFIDENCE_TONES[confidence]}>{CONFIDENCE_LABELS[confidence]}</Badge>
      </div>
      <h2 className="text-style-title">{winner.name}</h2>
      <p className="text-style-body text-text-secondary">
        You picked it in {winner.wins} of {plural(rounds, 'round')}, {plural(lead, 'round')} ahead of {runnerUp.name}.{' '}
        {confidence === 'clear'
          ? 'A result like this is very unlikely to be luck.'
          : `If all versions were equally good, a result like this would still come up ${oddsText(luck)}.`}
      </p>
      <p className="text-style-caption">
        Price of a round: {formatTokens(winner.avgTokens)} tokens and {formatElapsed(winner.avgSec)} on average, against{' '}
        {formatTokens(runnerUp.avgTokens)} tokens and {formatElapsed(runnerUp.avgSec)} for the runner-up.
      </p>
    </div>
  );
}

function UseWinner({
  winner,
  projectId,
  sure,
  onOpenStages,
}: {
  winner: Standing['variant'];
  projectId: string;
  sure: boolean;
  onOpenStages: () => void;
}) {
  const variant = sure ? 'primary' : 'secondary';
  if (winner.kind === 'job') {
    return (
      <Button size="sm" variant={variant} onClick={onOpenStages}>
        Set it on a step in Agent setup
      </Button>
    );
  }
  return <UseProfile name={winner.profile.name} projectId={projectId} variant={variant} />;
}

function UseProfile({ name, projectId, variant }: { name: string; projectId: string; variant: 'primary' | 'secondary' }) {
  const profiles = useProfilesStore();
  const { projects } = useProjectsStore();
  const project = projects.find((item) => item.id === projectId)?.name ?? projectId;
  const { label, apply } = winnerAction(profiles, name, { id: projectId, name: project });
  return (
    <Button size="sm" variant={variant} disabled={!apply} onClick={apply}>
      {label}
    </Button>
  );
}

function NextSteps({
  test,
  verdict,
  onRepeat,
  onOpenStages,
}: {
  test: BlindTest;
  verdict: Verdict;
  onRepeat: (rounds: number) => void;
  onOpenStages: () => void;
}) {
  const sure = verdict.kind === 'winner' && verdict.confidence === 'clear';
  const needed = roundsForClearSweep(test.variants.length);
  const moreRounds = Math.max(needed, test.rounds.length + 2);
  return (
    <div className="space-y-2">
      <h3 className="text-style-overline">What next</h3>
      <div className="flex flex-wrap items-center gap-2">
        {verdict.kind === 'winner' ? (
          <UseWinner winner={verdict.winner.variant} projectId={test.projectId} sure={sure} onOpenStages={onOpenStages} />
        ) : null}
        <Button size="sm" variant={sure ? 'secondary' : 'primary'} onClick={() => onRepeat(moreRounds)}>
          <RotateCw size={14} aria-hidden />
          Repeat with {moreRounds} rounds
        </Button>
      </div>
      {sure ? null : (
        <p className="text-style-caption">
          With {plural(test.variants.length, 'version')}, one version has to win {needed} rounds in a row before luck is ruled out.
        </p>
      )}
    </div>
  );
}

function Notes({ test, onOpenRound }: { test: BlindTest; onOpenRound: (roundNumber: number) => void }) {
  const noted = test.rounds.filter((round) => round.note);
  if (noted.length === 0) return null;
  return (
    <div className="space-y-1.5">
      <h3 className="text-style-overline">Why you picked them</h3>
      <ul className="space-y-1 text-style-body text-text-secondary">
        {noted.map((round) => (
          <li key={round.roundNumber} className="flex items-baseline gap-2">
            <button
              type="button"
              className={cx('shrink-0 cursor-pointer font-medium text-heading hover:underline', focusRing)}
              onClick={() => onOpenRound(round.roundNumber)}>
              Round {round.roundNumber} · {round.pickedOption}
            </button>
            <span>{round.note}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function VerdictPanel({
  test,
  revealed,
  onReveal,
  onOpenRound,
  onRepeat,
  onOpenStages,
}: {
  test: BlindTest;
  revealed: boolean;
  onReveal: () => void;
  onOpenRound: (roundNumber: number) => void;
  onRepeat: (rounds: number) => void;
  onOpenStages: () => void;
}) {
  const rows = standings(test);
  const verdict = verdictOf(rows, test.rounds.length);
  return (
    <Panel padding="md" aria-label="Result" className="@container mx-auto max-w-5xl space-y-3">
      {revealed ? (
        <Headline verdict={verdict} rounds={test.rounds.length} />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 text-style-overline">
              <EyeOff size={14} aria-hidden />
              Your picks are saved
            </p>
            <h2 className="text-style-title">
              {verdict.kind === 'tie'
                ? 'The rounds are split evenly'
                : `One version won ${String(verdict.winner.wins)} of ${String(test.rounds.length)} rounds`}
            </h2>
            <p className="text-style-body text-text-secondary">You judged without knowing which version was which. Now see who it was.</p>
          </div>
          <Button variant="primary" onClick={onReveal}>
            Reveal the versions
          </Button>
        </div>
      )}
      <StandingsList rows={rows} rounds={test.rounds.length} revealed={revealed} onOpenRound={onOpenRound} />
      <p className="text-style-caption">
        Each square is one round. The letter is how the version was shown to you, and a filled square is a round it won. Tokens and time are
        averages for one round.
      </p>
      {revealed ? (
        <>
          <div className="grid items-start gap-4 border-t border-divider pt-3 @4xl:auto-cols-fr @4xl:grid-flow-col">
            <Notes test={test} onOpenRound={onOpenRound} />
            <NextSteps test={test} verdict={verdict} onRepeat={onRepeat} onOpenStages={onOpenStages} />
          </div>
        </>
      ) : null}
    </Panel>
  );
}
