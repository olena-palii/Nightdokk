import type { ProjectSetup } from '@/domain/projectSetup';
import { useWorkingModel } from '@/features/models/useWorkingModel';
import { MaxRunsField } from '@/features/manager-settings/SettingField';
import { EffortSelect } from '@/features/stage-config/stepEffort';
import { runModels } from '@/domain/types';
import { Card } from './Card';
import { SkillList } from './SkillList';

interface RoleProps<Value> {
  value: Value;
  projectId: string;
  onChange: (value: Value) => void;
}

function RoleFields<Value extends ProjectSetup['lead']>({
  role,
  value,
  projectId,
  onChange,
}: RoleProps<Value> & { role: 'lead' | 'managers' }) {
  const { model, note } = useWorkingModel(role, projectId);
  const owner = role === 'lead' ? 'the lead' : 'the managers';
  return (
    <>
      <div className="space-y-1.5">
        <EffortSelect
          label={`Effort of ${owner}`}
          step={{ model, effort: value.effort }}
          onChange={(effort) => onChange({ ...value, effort })}
        />
        <p className="text-style-caption">{note ?? `It uses ${runModels[model].name}, set in Settings, Models.`}</p>
      </div>
      <p className="text-style-caption">What every {role === 'lead' ? 'lead' : 'manager'} does is built in. Add what this project needs.</p>
      <SkillList owner={owner} chosen={value.skills} onChange={(skills) => onChange({ ...value, skills })} />
    </>
  );
}

export function LeadPart(props: RoleProps<ProjectSetup['lead']>) {
  return (
    <Card title="Lead">
      <RoleFields role="lead" {...props} />
    </Card>
  );
}

export function ManagersPart(props: RoleProps<ProjectSetup['managers']>) {
  const { value, onChange } = props;
  return (
    <Card title="Managers">
      <RoleFields role="managers" {...props} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-style-body">
        <span>Runs at once for one manager</span>
        <MaxRunsField
          label="Runs at once for one manager"
          value={value.maxRuns}
          onChange={({ maxRuns = value.maxRuns }) => onChange({ ...value, maxRuns })}
        />
      </div>
    </Card>
  );
}
