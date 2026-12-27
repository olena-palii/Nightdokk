import { roleStarts, type RoleStarts as RoleStartCount } from '@/domain/roleStarts';
import { coordinators } from '@/domain/runAgents';
import { scoreCards, type ScoreCard } from '@/domain/scoreCards';
import { STAGE_LABELS } from '@/domain/stages';
import type { Run } from '@/domain/types';
import { count } from '@/domain/usageMetrics';
import { useProfileColour } from '@/features/orchestrator-profiles/useProfileColour';
import { ProfileHead } from '@/features/profile-cards/ProfileHead';
import { Carousel, Meter, Panel } from '@/ui';

function Role({ starts: { role, runs, starts }, finished }: { starts: RoleStartCount; finished: number }) {
  const { label } = STAGE_LABELS[role];
  const average = Math.round((10 * starts) / runs) / 10;
  return (
    <li className="space-y-1">
      <div className="text-style-label">{label}</div>
      <div className="text-style-caption tabular-nums">
        {runs === 0 ? 'never started' : `${String(runs)} of ${count(finished, 'run')}, ${count(average, 'start')} each`}
      </div>
      <Meter value={Math.round((100 * runs) / finished)} label={`${label}, share of finished runs`} />
    </li>
  );
}

function ProfileRoles({ card, runs }: { card: ScoreCard<string>; runs: readonly Run[] }) {
  const colour = useProfileColour()(card.group);
  return (
    <Panel
      as="section"
      padding="md"
      aria-label={`Agents of ${card.group}`}
      className="space-y-3"
      style={{ borderTop: `var(--token-line-width-metric) solid ${colour}` }}>
      <ProfileHead card={card} coordinators={coordinators(runs)} />
      <ul className="space-y-3">
        {roleStarts(runs).map((starts) => (
          <Role key={starts.role} starts={starts} finished={card.finished} />
        ))}
      </ul>
    </Panel>
  );
}

const profileOf = (run: Run) => run.profile;

export function RoleStarts({ runs }: { runs: readonly Run[] }) {
  const cards = scoreCards(runs, profileOf, [...new Set(runs.map(profileOf))]).filter((card) => card.finished > 0);
  if (cards.length === 0) return null;
  const items = cards.map((card) => ({
    key: card.group,
    content: <ProfileRoles card={card} runs={runs.filter((run) => run.profile === card.group)} />,
  }));
  return (
    <Panel padding="md" className="min-w-0">
      <Carousel
        itemsName="profiles"
        minItemWidth={256}
        items={items}
        heading={<h2 className="text-style-heading">Which agents does the coordinator start?</h2>}
      />
    </Panel>
  );
}
