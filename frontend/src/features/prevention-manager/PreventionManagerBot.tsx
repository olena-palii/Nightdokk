import { FloatingChat } from '@/ui';
import { useManagerChat } from '@/features/manager-chat/useManagerChat';
import { preventionReply } from './preventionReplies';
import { useProjectsStore } from '@/store/projects';
import { useIssuesStore } from '@/store/issues';
import { useExperimentsStore } from '@/store/experiments';

export interface PreventionManagerBotProps {
  defaultOpen?: boolean;
  embedded?: boolean;
}

export function PreventionManagerBot({ defaultOpen = false, embedded = false }: PreventionManagerBotProps) {
  const { selectedProjectIds, isProjectVisible } = useProjectsStore();
  const { issues } = useIssuesStore();
  const { experiments, addExperiment } = useExperimentsStore();

  const visibleIssues = issues.filter((issue) => isProjectVisible(issue.projectId));
  const tagSet = Array.from(new Set(visibleIssues.flatMap((issue) => issue.tags))).sort();

  const chat = useManagerChat(defaultOpen, (prompt) =>
    preventionReply(prompt, {
      selectedProjectIds,
      visibleIssues,
      tagSet,
      experiments,
      addExperiment,
    }),
  );

  return (
    <FloatingChat
      {...chat}
      badgeLabel={`${String(tagSet.length)} tags`}
      badgeTone="review"
      embedded={embedded}
      quickActions={[
        ...chat.quickActions,
        { label: 'Summarize', prompt: 'Summarize prevention' },
        { label: 'Top recurring', prompt: 'Show top recurring tags' },
        { label: 'Suggest measure', prompt: 'Suggest next measure' },
      ]}
      welcome={
        <>
          Hi! I track prevention across <strong>{tagSet.length}</strong> issue tags. Ask for recurring tags, a summary, or type{' '}
          <span className="text-style-code">add measure: title | tag: ui-tokens</span>.
        </>
      }
      inputPlaceholder="add measure: … or top recurring"
    />
  );
}
