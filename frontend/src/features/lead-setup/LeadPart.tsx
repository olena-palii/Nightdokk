import type { DesignApprover, LeadProfile, RollbackStarter } from '@/domain/leadSetup';
import { useCompanyChange } from '@/features/company-change/useCompanyChange';
import { Block } from '@/features/manager-profiles/ProfileBlock';
import { Part } from '@/features/page-part/Part';
import { ChoiceChips } from '@/features/review-cost-parts/ChoiceChips';
import type { StageStepConfig } from '@/features/stage-config/stageData';
import { AgentEditor } from '@/features/stage-steps/StageStepList';
import type { LeadProfileChange } from '@/store/leadSetup';
import { Panel } from '@/ui';

const APPROVES = 'Who approves designs';
const APPROVERS: Record<DesignApprover, { label: string; means: string }> = {
  you: { label: 'Always you', means: 'Every design waits for you.' },
  auto: { label: 'Auto', means: 'The lead approves designs, and asks you only about doubtful points.' },
  lead: { label: 'Always the lead', means: 'The lead decides about every design.' },
};
const OPTIONS = (Object.keys(APPROVERS) as DesignApprover[]).map((value) => ({ value, label: APPROVERS[value].label }));

const STARTS = 'Who starts rollbacks';
const STARTERS: Record<RollbackStarter, { label: string; means: string }> = {
  you: { label: 'Always you', means: 'The lead only suggests a rollback.' },
  auto: {
    label: 'Auto',
    means: 'After you report a problem, the lead rolls back the change that is proven to cause it. Otherwise it asks you.',
  },
  lead: { label: 'Always the lead', means: 'The lead decides about every rollback.' },
};
const STARTER_OPTIONS = (Object.keys(STARTERS) as RollbackStarter[]).map((value) => ({ value, label: STARTERS[value].label }));

export function LeadPart({ profile, update }: { profile: LeadProfile; update: (patch: LeadProfileChange) => void }) {
  const { model, effort, agent, skills } = profile;
  const { change, question } = useCompanyChange<StageStepConfig>(model, 'lead', (next) =>
    update({ model: next.model, effort: next.effort, agent: next.agent, skills: next.skills }),
  );
  return (
    <Block title="Project lead" note="One per project. It talks with you, writes designs and gives work to the managers.">
      <Panel padding="md" className="space-y-4">
        <AgentEditor
          name="Project lead"
          step={{ id: 'lead', name: 'Project lead', description: '', enabled: true, agent, model, effort, skills }}
          onChange={change}
        />
        <Part title={APPROVES}>
          <ChoiceChips label={APPROVES} options={OPTIONS} value={profile.approver} onChange={(approver) => update({ approver })} />
          <p className="text-style-caption">{APPROVERS[profile.approver].means}</p>
        </Part>
        <Part title={STARTS}>
          <ChoiceChips label={STARTS} options={STARTER_OPTIONS} value={profile.rollbacks} onChange={(rollbacks) => update({ rollbacks })} />
          <p className="text-style-caption">{STARTERS[profile.rollbacks].means}</p>
        </Part>
      </Panel>
      {question}
    </Block>
  );
}
