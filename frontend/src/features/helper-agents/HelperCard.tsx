import type { HelperAgent } from '@/domain/projectSetup';
import { withMember } from '@/domain/lists';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { agents, skills } from '@/features/definition-texts/definitions';
import { useModelChoices } from '@/features/model-options/useModelOptions';
import { EffortSelect, withModel } from '@/features/stage-config/stepEffort';
import { ChipsField } from '@/features/step-conditions/ChipsField';
import { Panel, Select, Switch, type SelectOption } from '@/ui';

export const roleOf = (agent: keyof typeof agents) => ({ name: agent, does: agents[agent].split('\n')[0] ?? '' });

export const isAgent = (name: string): name is keyof typeof agents => Object.hasOwn(agents, name);

export const AGENT_NAMES = Object.keys(agents).sort();
const AGENT_OPTIONS: readonly SelectOption<string>[] = AGENT_NAMES.map((name) => ({ value: name, label: name }));
const SKILL_NAMES = Object.keys(skills).sort();

function ModelRow({ helper, projectId, onChange }: { helper: HelperAgent; projectId: string; onChange: (next: HelperAgent) => void }) {
  const { resolve, choices } = useModelChoices('lead', projectId);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-style-caption">
      <label className="inline-flex items-center gap-1.5">
        <span className="text-text-muted">Model</span>
        <Select
          aria-label={`Model for ${helper.name}`}
          value={helper.model}
          options={choices}
          onChange={(model) => onChange(withModel(helper, model, resolve(model)))}
        />
      </label>
      <EffortSelect
        label={`Effort for ${helper.name}`}
        step={{ model: resolve(helper.model), effort: helper.effort }}
        onChange={(effort) => onChange({ ...helper, effort })}
      />
    </div>
  );
}

function HelperFields({ helper, projectId, onChange }: { helper: HelperAgent; projectId: string; onChange: (next: HelperAgent) => void }) {
  return (
    <>
      <ModelRow helper={helper} projectId={projectId} onChange={onChange} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="inline-flex items-center gap-2">
          <label className="inline-flex items-center gap-1.5">
            <span className="text-text-muted">Agent</span>
            <Select
              aria-label={`Agent for ${helper.name}`}
              value={helper.agent}
              options={AGENT_OPTIONS}
              onChange={(agent) => onChange({ ...helper, agent, ...(helper.added && isAgent(agent) ? roleOf(agent) : {}) })}
            />
          </label>
          <DefinitionLink name={helper.agent} label="View agent" aria-label={`View agent: ${helper.agent}`} />
        </span>
      </div>
      <ChipsField
        title="Skills"
        label={`Skills for ${helper.name}`}
        options={SKILL_NAMES}
        chosen={helper.skills}
        onToggle={(skill) => onChange({ ...helper, skills: withMember(helper.skills, skill, !helper.skills.includes(skill)) })}
      />
    </>
  );
}

export function HelperCard({
  helper,
  projectId,
  onChange,
}: {
  helper: HelperAgent;
  projectId: string;
  onChange: (next: HelperAgent) => void;
}) {
  const { choices } = useModelChoices('lead', projectId);
  const model = choices.find(({ value }) => value === helper.model)?.label ?? helper.model;
  return (
    <Panel as="li" padding="md" className="space-y-1">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-style-subheading">{helper.name}</h3>
          <p className="text-style-caption">{helper.does}</p>
          <p className="text-style-caption">Model: {model}</p>
        </div>
        {helper.required ? null : (
          <Switch
            aria-label={`Enable ${helper.name}`}
            checked={helper.enabled}
            onCheckedChange={(enabled) => onChange({ ...helper, enabled })}
          />
        )}
      </div>
      <details className="text-style-caption">
        <summary aria-label={`Change ${helper.name}`} className="w-fit cursor-pointer py-1 hover:text-heading">
          Change
        </summary>
        <div className="space-y-3 pt-2">
          <HelperFields helper={helper} projectId={projectId} onChange={onChange} />
        </div>
      </details>
    </Panel>
  );
}
