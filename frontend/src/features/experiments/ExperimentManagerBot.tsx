import type { ExperimentRecord } from '@/domain/types';
import { FloatingChat } from '@/ui';
import { experimentReply } from '@/features/experiment-manager/experimentReplies';
import { useManagerChat } from '@/features/manager-chat/useManagerChat';
import { useProjectsStore } from '@/store/projects';
import { useExperimentsStore } from '@/store/experiments';
import { useIssuesStore } from '@/store/issues';

export interface ExperimentManagerBotProps {
  reportExperiment?: ExperimentRecord | null;
  defaultOpen?: boolean;
  embedded?: boolean;
}

export function ExperimentManagerBot({ reportExperiment = null, defaultOpen = false, embedded = false }: ExperimentManagerBotProps) {
  const { selectedProjectIds, isProjectVisible } = useProjectsStore();
  const { experiments, addExperiment, updateExperiment } = useExperimentsStore();
  const { issues } = useIssuesStore();

  const visibleExperiments = experiments.filter((exp) => exp.projectIds.length === 0 || exp.projectIds.some((id) => isProjectVisible(id)));

  const chat = useManagerChat(defaultOpen, (prompt) =>
    experimentReply(prompt, {
      reportExperiment,
      visibleExperiments,
      issues,
      selectedProjectIds,
      addExperiment,
      updateExperiment,
    }),
  );

  return (
    <FloatingChat
      {...chat}
      badgeLabel={`${String(visibleExperiments.filter((experiment) => experiment.status === 'active').length)} active`}
      badgeTone="run"
      embedded={embedded}
      quickActions={[
        ...chat.quickActions,
        {
          label: 'Summarize',
          prompt: reportExperiment ? 'Summarize experiment report' : 'Summarize experiments',
        },
      ]}
      welcome={
        <>
          Hi! I can help manage your <strong>{visibleExperiments.length}</strong> experiments. Ask for a report summary, or type{' '}
          <span className="text-style-code">create experiment: ...</span> or <span className="text-style-code">edit experiment: ...</span>.
        </>
      }
      inputPlaceholder="create experiment: … or summarize report"
    />
  );
}
