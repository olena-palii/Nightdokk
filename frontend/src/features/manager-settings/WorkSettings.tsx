import { settingsOf, type Manager } from '@/domain/managers';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { useWorkingModel } from '@/features/models/useWorkingModel';
import { Part } from '@/features/page-part/Part';
import { EffortSelect } from '@/features/stage-config/stepEffort';
import { useManagersStore } from '@/store/managers';
import { runModels } from '@/domain/types';
import { MAX_RUNS, MaxRunsField } from './SettingField';

function SetupPart({ projectId }: { projectId: string }) {
  return (
    <Part title="Setup" note="Effort, skills, helper agents and who decides are set once for the whole project.">
      <p className="text-style-body">
        <RecordLink to={{ page: 'project-setup', projectId }}>Project setup</RecordLink>
      </p>
    </Part>
  );
}

function OwnSettings({ manager }: { manager: Manager }) {
  const { profiles, changeSettings } = useManagersStore();
  const profile = profiles.find(({ name }) => name === manager.profile);
  if (!profile) throw new Error(`Manager ${manager.name} has an unknown profile`);
  const settings = settingsOf(manager, profile);
  const { model, note } = useWorkingModel('managers', undefined);
  return (
    <>
      <Part title="Effort" note={note ?? `It uses ${runModels[model].name}, set in Settings, Models.`}>
        <EffortSelect
          label="Effort"
          step={{ model, effort: settings.effort }}
          onChange={(effort) => changeSettings(manager.id, { effort })}
        />
      </Part>
      <Part title={MAX_RUNS}>
        <MaxRunsField value={settings.maxRuns} onChange={(patch) => changeSettings(manager.id, patch)} />
      </Part>
    </>
  );
}

export function WorkSettings({ manager }: { manager: Manager }) {
  return manager.projectId ? <SetupPart projectId={manager.projectId} /> : <OwnSettings manager={manager} />;
}
