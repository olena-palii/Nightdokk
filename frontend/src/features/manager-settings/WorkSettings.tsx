import { settingsOf, type Manager, type RunQuestionRule } from '@/domain/managers';
import { useModelOptions } from '@/features/model-options/useModelOptions';
import { Part } from '@/features/page-part/Part';
import { EffortSelect, withModel } from '@/features/stage-config/stepEffort';
import { useManagersStore } from '@/store/managers';
import { NumberField, Select, type SelectOption } from '@/ui';

const RUN_QUESTION_OPTIONS: readonly SelectOption<RunQuestionRule>[] = [
  { value: 'answer', label: 'Answers when it knows the answer' },
  { value: 'leave', label: 'Leaves it to you' },
];
const MAX_RUNS = 'Most runs at once';
const RUN_ASKS = 'When a run asks';

export function WorkSettings({ manager }: { manager: Manager }) {
  const { profiles, changeSettings } = useManagersStore();
  const modelOptions = useModelOptions();
  const profile = profiles.find(({ name }) => name === manager.profile);
  if (!profile) throw new Error(`Manager ${manager.name} has an unknown profile`);
  const settings = settingsOf(manager, profile);
  const change = (patch: Partial<typeof settings>) => changeSettings(manager.id, patch);
  return (
    <>
      <Part title="Profile" note={profile.about}>
        <p className="text-style-body">{profile.name}</p>
      </Part>
      <Part title="Model" note="The number is the version it uses now. When a newer one comes out, the manager moves to it by itself.">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Select
            aria-label="Model"
            value={settings.model}
            options={modelOptions}
            onChange={(model) => {
              const next = withModel(settings, model);
              change({ model: next.model, effort: next.effort });
            }}
          />
          <EffortSelect label="Effort" step={settings} onChange={(effort) => change({ effort })} />
        </div>
      </Part>
      <Part title={MAX_RUNS}>
        <div className="w-32">
          <NumberField
            label={MAX_RUNS}
            aria-label={MAX_RUNS}
            value={settings.maxRuns}
            min={1}
            max={20}
            onChange={(maxRuns) => change({ maxRuns })}
          />
        </div>
      </Part>
      <Part title={RUN_ASKS}>
        <Select
          aria-label={RUN_ASKS}
          value={settings.whenRunAsks}
          options={RUN_QUESTION_OPTIONS}
          onChange={(whenRunAsks) => change({ whenRunAsks })}
        />
      </Part>
    </>
  );
}
