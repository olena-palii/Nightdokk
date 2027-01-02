import type { EffortLevel } from '@/domain/effort';
import type { Manager } from '@/domain/managers';
import { useWorkingModel } from '@/features/models/useWorkingModel';
import { EffortSelect } from '@/features/stage-config/stepEffort';

interface ChatModelNoteProps {
  manager: Manager;
  effort: EffortLevel;
  onChange: (effort: EffortLevel) => void;
}

export function ChatModelNote({ manager, effort, onChange }: ChatModelNoteProps) {
  const { model, note } = useWorkingModel(manager.lead ? 'lead' : 'managers', manager.projectId ?? undefined);
  const shared = manager.projectId && !manager.lead ? 'Counts for every manager of this project.' : undefined;
  return (
    <div className="space-y-1">
      {note ? <p className="text-style-caption">{note}</p> : null}
      <EffortSelect compact label={`Effort of ${manager.name}`} listNote={shared} step={{ model, effort }} onChange={onChange} />
    </div>
  );
}
