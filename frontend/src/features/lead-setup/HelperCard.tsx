import { anotherCompany, type HelperAgent } from '@/domain/leadSetup';
import { withMember } from '@/domain/lists';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { agents, skills } from '@/features/definition-texts/definitions';
import { useModelOptions } from '@/features/model-options/useModelOptions';
import { LimitsEditor } from '@/features/stage-config/LimitsEditor';
import { EffortSelect, withModel } from '@/features/stage-config/stepEffort';
import { ChipsField } from '@/features/step-conditions/ChipsField';
import { Panel, Select, Switch, type SelectOption } from '@/ui';

export const roleOf = (agent: keyof typeof agents) => ({ name: agent, does: agents[agent].split('\n')[0] ?? '' });

export const isAgent = (name: string): name is keyof typeof agents => Object.hasOwn(agents, name);

export const AGENT_NAMES = Object.keys(agents).sort();
const AGENT_OPTIONS: readonly SelectOption<string>[] = AGENT_NAMES.map((name) => ({ value: name, label: name }));
const SKILL_NAMES = Object.keys(skills).sort();

function ModelRow({ helper, onChange }: { helper: HelperAgent; onChange: (next: HelperAgent) => void }) {
  const modelOptions = useModelOptions();
  const fallbacks: readonly SelectOption<string>[] = [
    { value: '', label: 'None, wait' },
    ...modelOptions.filter(({ value }) => anotherCompany(helper.model, value)),
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-style-caption">
      <label className="inline-flex items-center gap-1.5">
        <span className="text-text-muted">Model</span>
        <Select
          aria-label={`Model for ${helper.name}`}
          value={helper.model}
          options={modelOptions}
          onChange={(model) =>
            onChange({
              ...helper,
              ...withModel({ model: helper.model, effort: helper.effort }, model),
              fallback: helper.fallback && !anotherCompany(model, helper.fallback) ? null : helper.fallback,
            })
          }
        />
      </label>
      <EffortSelect label={`Effort for ${helper.name}`} step={helper} onChange={(effort) => onChange({ ...helper, effort })} />
      <label className="inline-flex items-center gap-1.5">
        <span className="text-text-muted">Fallback</span>
        <Select
          aria-label={`Fallback for ${helper.name}`}
          value={helper.fallback ?? ''}
          options={fallbacks}
          onChange={(value) => onChange({ ...helper, fallback: modelOptions.find((option) => option.value === value)?.value ?? null })}
        />
      </label>
    </div>
  );
}

export function HelperCard({ helper, onChange }: { helper: HelperAgent; onChange: (next: HelperAgent) => void }) {
  return (
    <Panel as="li" padding="md" className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-style-subheading">{helper.name}</h3>
          <p className="text-style-caption">{helper.does}</p>
        </div>
        {helper.required ? null : (
          <Switch
            aria-label={`Enable ${helper.name}`}
            checked={helper.enabled}
            onCheckedChange={(enabled) => onChange({ ...helper, enabled })}
          />
        )}
      </div>
      <ModelRow helper={helper} onChange={onChange} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-style-caption">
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
        <LimitsEditor
          labelPrefix={helper.name}
          fields={['maxMinutes', 'maxTokens']}
          limits={helper.limits}
          onChange={(limits) => onChange({ ...helper, limits })}
        />
      </div>
      <ChipsField
        title="Skills"
        label={`Skills for ${helper.name}`}
        options={SKILL_NAMES}
        chosen={helper.skills}
        onToggle={(skill) => onChange({ ...helper, skills: withMember(helper.skills, skill, !helper.skills.includes(skill)) })}
      />
    </Panel>
  );
}
