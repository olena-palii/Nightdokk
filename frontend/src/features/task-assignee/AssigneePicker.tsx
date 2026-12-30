import type { TaskAssignee } from '@/domain/types';
import { AgentIcon, HumanIcon, Select } from '@/ui';

const ASSIGNEES = [
  { value: 'you', label: 'You', icon: <HumanIcon /> },
  { value: 'agent', label: 'Agent', icon: <AgentIcon /> },
] as const;

export interface AssigneePickerProps {
  assignee: TaskAssignee;
  taskTitle: string;
  onChange: (assignee: TaskAssignee) => void;
}

export function AssigneePicker({ assignee, taskTitle, onChange }: AssigneePickerProps) {
  return (
    <Select
      variant="quiet"
      aria-label={`Assignee of ${taskTitle}`}
      value={assignee}
      options={ASSIGNEES}
      onChange={onChange}
      className="-ml-1 shrink-0 text-text-muted"
    />
  );
}
