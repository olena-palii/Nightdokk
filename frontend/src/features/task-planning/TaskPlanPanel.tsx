import { questionTitle } from '@/domain/planning';
import type { BoardTask, TaskPlan } from '@/domain/types';
import { Button, Dialog } from '@/ui';
import { QuestionReplyBox } from '@/features/agent-question/QuestionReplyBox';
import { ItemKey } from '@/features/item-keys/ItemKey';

export interface TaskPlanPanelProps {
  taskId: string;
  plan: Exclude<TaskPlan, { state: 'not_started' }>;
  onAnswer: (answer: string) => void;
  onApprove: () => void;
  onRequestChange: () => void;
}

export function TaskPlanPanel({ taskId, plan, onAnswer, onApprove, onRequestChange }: TaskPlanPanelProps) {
  return (
    <div className="space-y-4">
      {plan.answers.length > 0 ? (
        <dl aria-label="Answered questions" className="space-y-2">
          {plan.answers.map(({ question, answer }, index) => (
            <div key={index}>
              <dt className="text-style-caption">{questionTitle(question)}</dt>
              <dd className="text-style-body">{answer}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {plan.state === 'thinking' ? (
        <p className="text-style-body">Reading the code and preparing the next question. You can close this and come back.</p>
      ) : null}

      {plan.state === 'question' ? (
        <QuestionReplyBox
          key={plan.answers.length}
          targetId={taskId}
          question={plan.question}
          onReply={(_, answer) => onAnswer(answer)}
          submitLabel="Answer"
          compact
        />
      ) : null}

      {plan.state === 'awaiting_approval' ? (
        <>
          <div>
            <h3 className="mb-2 text-style-overline">Plan</h3>
            <ol className="list-decimal space-y-1 pl-5 text-style-body">
              {plan.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={onRequestChange}>
              Change plan
            </Button>
            <Button variant="success" onClick={onApprove}>
              Approve plan
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}

export interface TaskPlanDialogProps extends Omit<TaskPlanPanelProps, 'taskId'> {
  task: BoardTask;
  onClose: () => void;
}

export function TaskPlanDialog({ task, onClose, ...panel }: TaskPlanDialogProps) {
  return (
    <Dialog open title={task.title} onClose={onClose}>
      <ItemKey value={task.key} className="mb-3 block" />
      <TaskPlanPanel taskId={task.id} {...panel} />
    </Dialog>
  );
}
