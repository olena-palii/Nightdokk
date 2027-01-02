import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { HelperAgent, LeadProfile } from '@/domain/leadSetup';
import { runModels, type RunModelId } from '@/domain/types';
import { useModelChoices } from '@/features/model-options/useModelOptions';
import { newId } from '@/domain/newId';
import type { agents } from '@/features/definition-texts/definitions';
import { Block } from '@/features/manager-profiles/ProfileBlock';
import type { LeadProfileChange } from '@/store/leadSetup';
import { Button, Panel, Select } from '@/ui';
import { AGENT_NAMES, HelperCard, isAgent, roleOf } from './HelperCard';

const newHelper = (agent: keyof typeof agents, model: RunModelId): HelperAgent => ({
  ...roleOf(agent),
  id: newId(),
  added: true,
  enabled: true,
  model: 'default',
  effort: runModels[model].defaultEffort,
  agent,
  limits: { maxMinutes: 10, maxTokens: 30_000 },
  skills: [],
});

interface AddHelperProps {
  free: readonly string[];
  model: RunModelId;
  onAdd: (helper: HelperAgent) => void;
  onClose: () => void;
}

function AddHelper({ free, model, onAdd, onClose }: AddHelperProps) {
  const [agent, setAgent] = useState(free[0] ?? '');
  return (
    <Panel padding="sm" className="flex flex-wrap items-center gap-2">
      <Select
        aria-label="New helper agent"
        value={agent}
        options={free.map((name) => ({ value: name, label: name }))}
        onChange={setAgent}
      />
      <Button size="sm" variant="primary" onClick={() => (isAgent(agent) ? onAdd(newHelper(agent, model)) : undefined)}>
        Add
      </Button>
      <Button size="sm" variant="ghost" onClick={onClose}>
        Cancel
      </Button>
    </Panel>
  );
}

interface HelperAgentsProps {
  profile: LeadProfile;
  projectId: string;
  update: (patch: LeadProfileChange) => void;
}

export function HelperAgents({ profile, projectId, update }: HelperAgentsProps) {
  const { resolve } = useModelChoices('lead', projectId);
  const [adding, setAdding] = useState(false);
  const { helpers } = profile;
  const free = AGENT_NAMES.filter((name) => !helpers.some((helper) => helper.agent === name));
  return (
    <Block
      title="Helper agents"
      note="The lead and the managers of boards call them for one job."
      action={
        adding || !free.length ? null : (
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            <Plus size={14} aria-hidden /> Add helper agent
          </Button>
        )
      }>
      {adding ? (
        <AddHelper
          free={free}
          model={resolve('default')}
          onClose={() => setAdding(false)}
          onAdd={(helper) => {
            update({ helpers: [...helpers, helper] });
            setAdding(false);
          }}
        />
      ) : null}
      <ul className="space-y-2">
        {helpers.map((helper) => (
          <HelperCard
            key={helper.id}
            helper={helper}
            projectId={projectId}
            onChange={(next) => update({ helpers: helpers.map((item) => (item.id === next.id ? next : item)) })}
          />
        ))}
      </ul>
    </Block>
  );
}
