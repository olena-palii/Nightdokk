import { Crown } from 'lucide-react';
import { useState } from 'react';
import { MIN_COMPARED_RUNS } from '@/domain/groupComparison';
import { coordinators } from '@/domain/runAgents';
import { scoreCards, verdict, type ScoredCard, type Verdict } from '@/domain/scoreCards';
import type { Run } from '@/domain/types';
import { ProfileLink } from '@/features/orchestrator-profiles/ProfileLink';
import { useProfileColour } from '@/features/orchestrator-profiles/useProfileColour';
import { HeadToHead } from '@/features/score-comparison/HeadToHead';
import { ScoreRules } from '@/features/score-comparison/ScoreRules';
import { Panel } from '@/ui';
import { ProfileCard } from './ProfileCard';

const profileOf = (run: Run) => run.profile;

function Headline({ result }: { result: Verdict<string> }) {
  if (result.kind === 'none')
    return <p className="text-style-body">No profile has {MIN_COMPARED_RUNS} finished runs yet, so none leads.</p>;
  if (result.kind === 'tie') {
    return (
      <p className="text-style-body">
        <b>{result.groups.join(' and ')}</b> share the lead at {result.score}.
      </p>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <Crown aria-hidden className="size-5 shrink-0 text-accent-text" />
      <p className="text-style-body">
        <b className="text-style-title">{result.group}</b> leads with {result.score}.
      </p>
    </div>
  );
}

export function ProfileCards({ runs }: { runs: readonly Run[] }) {
  const colourOf = useProfileColour();
  const [picked, setPicked] = useState<readonly string[]>([]);
  const cards = scoreCards(runs, profileOf, [...new Set(runs.map(profileOf))]);
  const scored = cards.filter((card): card is ScoredCard<string> => card.kind === 'scored');
  const chosen = picked.flatMap((profile) => scored.filter((card) => card.group === profile));
  const [first, second] = chosen;
  const toggle = (profile: string) =>
    setPicked((current) => (current.includes(profile) ? current.filter((item) => item !== profile) : [...current, profile].slice(-2)));

  return (
    <Panel padding="md" className="min-w-0 space-y-3">
      <div className="space-y-1">
        <div className="flex items-center gap-1">
          <h2 className="text-style-heading">Which profile is winning the night shift?</h2>
          <ScoreRules />
        </div>
        <Headline result={verdict(cards)} />
      </div>
      <ol className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 sm:grid sm:snap-none sm:grid-cols-[repeat(auto-fit,minmax(16rem,1fr))] sm:overflow-visible">
        {cards.map((card) => (
          <li key={card.group} className="w-64 shrink-0 snap-start sm:w-auto">
            <ProfileCard
              card={card}
              colour={colourOf(card.group)}
              coordinators={coordinators(runs.filter((run) => run.profile === card.group))}
              comparing={picked.includes(card.group)}
              onCompare={toggle}
            />
          </li>
        ))}
      </ol>
      {first && second ? (
        <HeadToHead
          a={{ ...first, colour: colourOf(first.group), name: <ProfileLink profile={first.group} /> }}
          b={{ ...second, colour: colourOf(second.group), name: <ProfileLink profile={second.group} /> }}
          onClose={() => setPicked([])}
        />
      ) : first ? (
        <p className="text-style-caption">Pick one more card to compare with {first.group}.</p>
      ) : null}
    </Panel>
  );
}
