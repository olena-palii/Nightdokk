import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { HelperAgent, LeadProfile } from '@/domain/leadSetup';
import { runModels } from '@/domain/types';
import { agents } from '@/features/definition-link/definitions';
import { Block } from '@/features/manager-profiles/ProfileBlock';
import type { LeadProfileChange } from '@/store/leadSetup';
import { Button, Panel, Select } from '@/ui';
import { AGENT_NAMES, HelperCard } from './HelperCard';

const NEW_HELPER_MODEL = 'claude-sonnet';

const newHelper = (agent: keyof typeof agents): HelperAgent => ({
  id: agent,
  name: agent,
  does: agents[agent].split('\n')[0] ?? '',
  enabled: true,
  model: NEW_HELPER_MODEL,
  effort: runModels[NEW_HELPER_MODEL].defaultEffort,
  fallback: null,
  agent,
  limits: { maxMinutes: 10, maxTokens: 30_000 },
  skills: [],
});

const isAgent = (name: string): name is keyof typeof agents => Object.hasOwn(agents, name);

function AddHelper({ free, onAdd, onClose }: { free: readonly string[]; onAdd: (helper: HelperAgent) => void; onClose: () => void }) {
  const [agent, setAgent] = useState(free[0] ?? '');
  return (
    <Panel padding="sm" className="flex flex-wrap items-center gap-2">
      <Select
        aria-label="New helper agent"
        value={agent}
        options={free.map((name) => ({ value: name, label: name }))}
        onChange={setAgent}
      />
      <Button size="sm" variant="primary" onClick={() => (isAgent(agent) ? onAdd(newHelper(agent)) : undefined)}>
        Add
      </Button>
      <Button size="sm" variant="ghost" onClick={onClose}>
        Cancel
      </Button>
    </Panel>
  );
}

export function HelperAgents({ profile, update }: { profile: LeadProfile; update: (patch: LeadProfileChange) => void }) {
  const [adding, setAdding] = useState(false);
  const { helpers } = profile;
  const free = AGENT_NAMES.filter((name) => !helpers.some((helper) => helper.agent === name || helper.id === name));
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
            onChange={(next) => update({ helpers: helpers.map((item) => (item.id === next.id ? next : item)) })}
          />
        ))}
      </ul>
    </Block>
  );
}
