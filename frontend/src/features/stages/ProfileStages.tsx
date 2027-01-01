import type { ReactNode } from 'react';
import { RUN_STAGE_LABELS, RUN_STAGES, type RunStageId } from '@/domain/orchestratorRuns';
import { STEP_STAGE } from '@/domain/stages';
import { RunLimits, StageCard } from '@/features/stage-cards/StageCard';
import type { StageConfigId } from '@/features/stage-config/stageData';
import { ProfileChooser } from '@/features/orchestrator-profiles/ProfileChooser';
import { useProfilesStore, type ProfilesStore } from '@/store/profiles';
import { cx, Panel } from '@/ui';

const STAGE_NOTE: Record<RunStageId, string> = {
  work: 'One agent does the whole work of a run.',
  checks: 'Gate 1. The pull request must meet all three. If it does not, the run goes back to Work by itself.',
  agent_review:
    'Gate 2. The steps that are on and fit the change run at the same time. One with areas or sizes fits only when the change matches them. If none fits, the run goes on and says “No review”.',
  review: 'You or the manager approve the commit or request changes. Each manager says who, on its Settings tab.',
};

const PULL_REQUEST_CONDITIONS = [
  { title: 'CI is green', note: 'The checks each project already has on GitHub.' },
  { title: 'No merge conflicts', note: 'When the main branch changed the same lines, an agent merges it and resolves the conflict.' },
  { title: 'No unresolved comments', note: 'An agent fixes or answers every open comment, yours included.' },
];

function PullRequestConditions() {
  return (
    <Panel as="ul" aria-label="Pull request conditions" className="divide-y divide-divider">
      {PULL_REQUEST_CONDITIONS.map(({ title, note }) => (
        <li key={title} className="space-y-0.5 px-4 py-3">
          <p className="text-style-subheading">{title}</p>
          <p className="text-style-caption text-text-secondary">{note}</p>
        </li>
      ))}
    </Panel>
  );
}

export function profileTitle({ current, draft }: Pick<ProfilesStore, 'current' | 'draft'>): string {
  return draft && current === draft.profile ? `${draft.base.name}, unsaved edits` : current.name;
}

function Block({ order, title, note, children }: { order?: number; title: string; note: string; children?: ReactNode }) {
  return (
    <Panel as="section" padding="md" className="space-y-4 bg-surface-muted">
      <div className="space-y-0.5">
        <div className="flex items-baseline gap-2 text-style-title">
          {order ? (
            <span aria-hidden className="tabular-nums text-accent-text">
              {order}
            </span>
          ) : null}
          <h3>{title}</h3>
        </div>
        <p className="text-style-caption text-text-secondary">{note}</p>
      </div>
      {children}
    </Panel>
  );
}

export function ProfileStages({ onSelectStage }: { onSelectStage: (id: StageConfigId) => void }) {
  const { current, draft, update } = useProfilesStore();
  const { stages } = current;
  const work = stages.find((item) => item.kind === 'work');
  const title = `Profile: ${profileTitle({ current, draft })}`;

  return (
    <section aria-label={title} className="space-y-6">
      <Panel padding="md">
        <ProfileChooser />
      </Panel>
      {work ? (
        <Block title="Run limits" note="For the whole run. Code stops a run that reaches one.">
          <RunLimits work={work} update={update} />
        </Block>
      ) : null}
      {RUN_STAGES.map((id, step) => {
        const group = stages.filter((item) => STEP_STAGE[item.id] === id);
        return (
          <Block key={id} order={step + 1} title={RUN_STAGE_LABELS[id].label} note={STAGE_NOTE[id]}>
            {id === 'checks' ? <PullRequestConditions /> : null}
            {group.length > 0 ? (
              <div className={cx('grid grid-cols-1 items-start gap-3', group.length > 1 && 'xl:grid-cols-2')}>
                {group.map((stage) => (
                  <StageCard key={stage.id} item={stage} onSelect={onSelectStage} update={update} />
                ))}
              </div>
            ) : null}
          </Block>
        );
      })}
    </section>
  );
}
