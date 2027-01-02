import { settingsOf, type Manager, type ManagerSettings } from '@/domain/managers';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { useModelChoices } from '@/features/model-options/useModelOptions';
import { Part } from '@/features/page-part/Part';
import { EffortSelect } from '@/features/stage-config/stepEffort';
import { useLeadSetupStore } from '@/store/leadSetup';
import { useManagersStore } from '@/store/managers';
import { runModels } from '@/domain/types';
import { ApproverPart } from './ApproverPart';
import { MAX_RUNS, MaxRunsField, RUN_ASKS, RunAsksField } from './SettingField';

function LeadProfilePart({ projectId }: { projectId: string }) {
  const { profileOf } = useLeadSetupStore();
  return (
    <Part title="Lead profile" note="Its effort, skills and helper agents are set in Lead setup.">
      <p className="text-style-body">
        <RecordLink to={{ page: 'lead-setup', projectId }}>{profileOf(projectId).name}</RecordLink>
      </p>
    </Part>
  );
}

function EffortPart({
  settings,
  projectId,
  change,
}: {
  settings: ManagerSettings;
  projectId: string | undefined;
  change: (patch: Partial<ManagerSettings>) => void;
}) {
  const { resolve } = useModelChoices('managers', projectId);
  const model = resolve('default');
  return (
    <Part title="Effort" note={`It uses ${runModels[model].name}, set in Settings, Models.`}>
      <EffortSelect label="Effort" step={{ model, effort: settings.effort }} onChange={(effort) => change({ effort })} />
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
          <EffortPart settings={settings} projectId={manager.projectId ?? undefined} change={change} />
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
