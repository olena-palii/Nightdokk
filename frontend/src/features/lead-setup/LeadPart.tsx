import type { LeadProfile } from '@/domain/leadSetup';
import { useCompanyChange } from '@/features/company-change/useCompanyChange';
import { Block } from '@/features/manager-profiles/ProfileBlock';
import type { StageStepConfig } from '@/features/stage-config/stageData';
import { AgentEditor } from '@/features/stage-steps/StageStepList';
import type { LeadProfileChange } from '@/store/leadSetup';
import { Panel } from '@/ui';

export function LeadPart({ profile, update }: { profile: LeadProfile; update: (patch: LeadProfileChange) => void }) {
  const { model, effort, agent, skills } = profile;
  const { change, question } = useCompanyChange<StageStepConfig>(model, 'lead', (next) =>
    update({ model: next.model, effort: next.effort, agent: next.agent, skills: next.skills }),
  );
  return (
    <Block title="Project lead" note="One per project. It talks with you, writes designs and gives work to the managers.">
      <Panel padding="md">
        <AgentEditor
          name="Project lead"
          step={{ id: 'lead', name: 'Project lead', description: '', enabled: true, agent, model, effort, skills }}
          onChange={change}
        />
      </Panel>
      {question}
    </Block>
  );
}
