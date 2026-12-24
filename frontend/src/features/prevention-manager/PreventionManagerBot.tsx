import { FloatingChat, managerName, ownerOf } from '@/ui';
import { useChatLog } from '@/features/manager-chat/useChatLog';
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

  const { messages, send } = useChatLog('prevention', (prompt) =>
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
      title={managerName('prevention')}
      subtitle={`${String(tagSet.length)} tags · ${String(visibleIssues.length)} issues`}
      member={ownerOf('prevention')}
      badgeLabel={`${String(tagSet.length)} tags`}
      badgeTone="review"
      defaultOpen={defaultOpen}
      embedded={embedded}
      quickActions={[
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
      messages={messages}
      inputLabel={`Ask ${managerName('prevention')}`}
      inputPlaceholder="add measure: … or top recurring"
      onSend={send}
    />
  );
}
