import { settingsOf, type Manager, type ManagerSettings } from '@/domain/managers';
import { useCompanyChange } from '@/features/company-change/useCompanyChange';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { useModelOptions } from '@/features/model-options/useModelOptions';
import { Part } from '@/features/page-part/Part';
import { EffortSelect, withModel } from '@/features/stage-config/stepEffort';
import { useLeadSetupStore } from '@/store/leadSetup';
import { useManagersStore } from '@/store/managers';
import { Select } from '@/ui';
import { ApproverPart } from './ApproverPart';
import { MAX_RUNS, MaxRunsField, RUN_ASKS, RunAsksField } from './SettingField';

function LeadProfilePart({ projectId }: { projectId: string }) {
  const { profileOf } = useLeadSetupStore();
  return (
    <Part title="Lead profile" note="Its model, skills and helper agents are set in Lead setup.">
      <p className="text-style-body">
        <RecordLink to={{ page: 'lead-setup', projectId }}>{profileOf(projectId).name}</RecordLink>
      </p>
    </Part>
  );
}

function ModelPart({ settings, change }: { settings: ManagerSettings; change: (patch: Partial<ManagerSettings>) => void }) {
  const modelOptions = useModelOptions();
  const company = useCompanyChange<ManagerSettings>(settings.model, 'manager', ({ model, effort }) => change({ model, effort }));
  return (
    <Part title="Model" note="The number is the version it uses now. When a newer one comes out, the manager moves to it by itself.">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Select
          aria-label="Model"
          value={settings.model}
          options={modelOptions}
          onChange={(model) => company.change(withModel(settings, model))}
        />
        <EffortSelect label="Effort" step={settings} onChange={(effort) => change({ effort })} />
      </div>
      {company.question}
    </Part>
  );
}

export function WorkSettings({ manager }: { manager: Manager }) {
  const { profiles, changeSettings } = useManagersStore();
  const profile = profiles.find(({ name }) => name === manager.profile);
  if (!profile) throw new Error(`Manager ${manager.name} has an unknown profile`);
  const settings = settingsOf(manager, profile);
  const change = (patch: Partial<typeof settings>) => changeSettings(manager.id, patch);
  return (
    <>
      {manager.lead ? (
        <LeadProfilePart projectId={manager.projectId ?? ''} />
      ) : (
        <>
          <Part title="Profile" note={profile.about}>
            <p className="text-style-body">
              <RecordLink to={{ page: 'manager-setup', profile: profile.name }}>{profile.name}</RecordLink>
            </p>
          </Part>
          <ModelPart settings={settings} change={change} />
        </>
      )}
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
