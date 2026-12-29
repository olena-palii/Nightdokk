import { Bot, User } from 'lucide-react';
import type { TaskAssignee } from '@/domain/types';
import { Select } from '@/ui';

const ASSIGNEES = [
  { value: 'you', label: 'You', icon: <User size={14} aria-hidden /> },
  { value: 'agent', label: 'Agent', icon: <Bot size={14} aria-hidden /> },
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
      className="shrink-0"
    />
  );
}
