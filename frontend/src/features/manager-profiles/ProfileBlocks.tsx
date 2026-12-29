import type { ReactNode } from 'react';
import type { ActionRule, ManagerProfile } from '@/domain/managers';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { RecordLink } from '@/features/linked-text/LinkedText';
import { ActionRuleField, MAX_RUNS, MaxRunsField, RUN_ASKS, RunAsksField, SkillField } from '@/features/manager-settings/SettingField';
import { AgentEditor } from '@/features/stage-steps/StageStepList';
import { useProfilesStore } from '@/store/profiles';
import { Panel } from '@/ui';

interface BlockProps {
  profile: ManagerProfile;
  update: (patch: Partial<Omit<ManagerProfile, 'name'>>) => void;
}

const ROUTING_SKILL = 'Skill with the rules';

function Block({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <Panel as="section" padding="md" aria-label={title} className="space-y-4 bg-surface-muted">
      <div className="space-y-0.5">
        <h2 className="text-style-title">{title}</h2>
        <p className="text-style-caption">{note}</p>
      </div>
      {children}
    </Panel>
  );
}

function Rows({ rows }: { rows: readonly { label: string; value: ReactNode }[] }) {
  return (
    <Panel as="dl" padding="md" className="grid items-center gap-x-6 gap-y-3 text-style-body sm:grid-cols-[16rem_minmax(0,1fr)]">
      {rows.map(({ label, value }) => (
        <div key={label} className="contents">
          <dt className="text-text-secondary">{label}</dt>
          <dd className="max-sm:mb-2">{value}</dd>
        </div>
      ))}
    </Panel>
  );
}

function AgentBlock({ profile, update }: BlockProps) {
  const { agent, model, effort, skills } = profile;
  return (
    <Block title="Agent" note="New managers start with this model and effort. The ones you have keep their own.">
      <Panel padding="md">
        <AgentEditor
          name="Manager"
          step={{ id: 'manager', name: 'Manager', description: '', enabled: true, agent, model, effort, skills }}
          onChange={(next) => update({ agent: next.agent, model: next.model, effort: next.effort, skills: next.skills })}
        />
      </Panel>
    </Block>
  );
}

function RoutingBlock({ profile: { routingSkill }, update }: BlockProps) {
  const orchestratorDefault = useProfilesStore().marks.default;
  return (
    <Block
      title="Orchestrator for a task"
      note="The manager chooses an orchestrator profile for each task. You write the rules in the skill.">
      <Rows
        rows={[
          {
            label: ROUTING_SKILL,
            value: (
              <span className="inline-flex flex-wrap items-center gap-2">
                <SkillField label={ROUTING_SKILL} value={routingSkill} onChange={(next) => update({ routingSkill: next })} />
                {routingSkill ? <DefinitionLink name={routingSkill} label="Open the rules" /> : null}
              </span>
            ),
          },
          {
            label: routingSkill ? 'When no rule fits' : 'Every task gets',
            value: (
              <>
                The default profile, now <RecordLink to={{ page: 'stages', stageKey: null }}>{orchestratorDefault}</RecordLink>
              </>
            ),
          },
        ]}
      />
    </Block>
  );
}

function PermissionsBlock({ profile, update }: BlockProps) {
  const setRule = (what: string, rule: ActionRule) =>
    update({ actions: profile.actions.map((action) => (action.what === what ? { what, rule } : action)) });
  return (
    <Block
      title="What it may do"
      note="It reads everything. It never deletes anything or edits code, and it merges only what you accept. That is a rule in code, not a setting.">
      <Rows
        rows={[
          { label: 'Wakes when', value: profile.wakes },
          ...profile.actions.map(({ what, rule }) => ({
            label: what,
            value: <ActionRuleField what={what} value={rule} onChange={(next) => setRule(what, next)} />,
          })),
          { label: RUN_ASKS, value: <RunAsksField value={profile.whenRunAsks} onChange={update} /> },
          { label: MAX_RUNS, value: <MaxRunsField value={profile.maxRuns} onChange={update} /> },
        ]}
      />
    </Block>
  );
}

export function ProfileBlocks(props: BlockProps) {
  return (
    <>
      <AgentBlock {...props} />
      <RoutingBlock {...props} />
      <PermissionsBlock {...props} />
    </>
  );
}
