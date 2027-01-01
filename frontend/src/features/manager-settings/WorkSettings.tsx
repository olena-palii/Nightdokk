import { settingsOf, type Manager } from '@/domain/managers';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { useModelOptions } from '@/features/model-options/useModelOptions';
import { Part } from '@/features/page-part/Part';
import { EffortSelect, withModel } from '@/features/stage-config/stepEffort';
import { useManagersStore } from '@/store/managers';
import { Select } from '@/ui';
import { ApproverPart } from './ApproverPart';
import { MAX_RUNS, MaxRunsField, RUN_ASKS, RunAsksField } from './SettingField';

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
        <p className="text-style-body">
          <RecordLink to={{ page: 'manager-setup', profile: profile.name }}>{profile.name}</RecordLink>
        </p>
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
        <MaxRunsField value={settings.maxRuns} onChange={change} />
      </Part>
      <Part title={RUN_ASKS}>
        <RunAsksField value={settings.whenRunAsks} onChange={change} />
      </Part>
      {manager.lead ? null : <ApproverPart manager={manager} />}
    </>
  );
}
