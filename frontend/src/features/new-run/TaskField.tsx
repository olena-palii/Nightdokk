import { ChatInput, type ChatInputProps } from '@/ui';

export type TaskFieldProps = Pick<ChatInputProps, 'placeholder' | 'value' | 'onChange' | 'onSubmit' | 'attachments' | 'problem'>;

export function TaskField(input: TaskFieldProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-style-caption">
      <span className="text-text-muted">Task</span>
      <ChatInput label="Task" actions={null} {...input} />
    </div>
  );
}
