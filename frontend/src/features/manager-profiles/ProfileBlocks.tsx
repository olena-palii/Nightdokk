import type { ReactNode } from 'react';
import type { ActionRule } from '@/domain/managers';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { ActionRuleField, MAX_RUNS, MaxRunsField, RUN_ASKS, RunAsksField, SkillField } from '@/features/manager-settings/SettingField';
import { ProfileLink } from '@/features/orchestrator-profiles/ProfileLink';
import { AgentEditor } from '@/features/stage-steps/StageStepList';
import { useProfilesStore } from '@/store/profiles';
import { Panel } from '@/ui';
import { PageSkillsBlock } from './PageSkillsBlock';
import { Block, type BlockProps } from './ProfileBlock';

const ROUTING_SKILL = 'Skill with the rules';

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
  const { agent, effort, skills } = profile;
  return (
    <Block
      title="Agent"
      note="New managers start with this effort. The ones you have keep their own. Their model is set in Settings, Models.">
      <Panel padding="md">
        <AgentEditor
          name="Manager"
          step={{ id: 'manager', name: 'Manager', description: '', enabled: true, agent, model: 'default', effort, skills }}
          block="managers"
          fixedModel
          onChange={(next) => update({ agent: next.agent, effort: next.effort, skills: next.skills })}
        />
      </Panel>
    </Block>
  );
}

function RoutingBlock({ profile: { routingSkill }, update }: BlockProps) {
  const generalDefault = useProfilesStore().marks.default;
  return (
    <Block
      title="Run profile for a task"
      note="The manager chooses a run profile for each task, among those its project can use. You write the rules in the skill.">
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
                The default profile of the project. Without one of its own, <ProfileLink profile={generalDefault} />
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
      note="It reads everything. It never deletes anything or edits code. Who approves finished work is set on the Settings tab of each manager.">
      <Rows
        rows={[
          { label: 'Wakes when', value: profile.wakes },
          { label: 'Chat opens with it on', value: profile.opensOn.join(', ') || 'No page. You choose it in the chat.' },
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
      <PageSkillsBlock {...props} />
      <RoutingBlock {...props} />
      <PermissionsBlock {...props} />
    </>
  );
}
