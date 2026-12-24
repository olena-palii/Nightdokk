import { FloatingChat, managerName, ownerOf } from '@/ui';
import { useChatLog } from '@/features/manager-chat/useChatLog';
import { agentsReply } from './agentCommands';
import { runCounts } from '@/domain/runCounts';
import { useRunsStore } from '@/store/runs';
import { useProjectsStore } from '@/store/projects';
import { useIssuesStore } from '@/store/issues';

export interface AgentsManagerBotProps {
  activeRunId: string | null;
  defaultOpen?: boolean;
  embedded?: boolean;
}

export function AgentsManagerBot({ activeRunId, defaultOpen = false, embedded = false }: AgentsManagerBotProps) {
  const { runs, replyToRun, decidePr, pauseRun, resumeRun } = useRunsStore();
  const { isProjectVisible } = useProjectsStore();
  const { addRunIssue } = useIssuesStore();

  const visibleRuns = runs.filter((run) => isProjectVisible(run.projectId));
  const activeRun = runs.find((run) => run.id === activeRunId) ?? null;
  const counts = runCounts(visibleRuns);
  const { messages, send } = useChatLog('agents', (prompt) =>
    agentsReply(prompt, {
      visibleRuns,
      activeRun,
      actions: { replyToRun, addRunIssue, decidePr, pauseRun, resumeRun },
    }),
  );

  return (
    <FloatingChat
      title={managerName('agents')}
      subtitle={
        activeRun ? `${activeRun.id} · ${activeRun.title}` : `${String(counts.running)} running · ${String(counts.needYou)} need you`
      }
      member={ownerOf('agents')}
      badgeLabel={activeRun || counts.needYou === 0 ? undefined : `${String(counts.needYou)} need you`}
      badgeTone="attention"
      defaultOpen={defaultOpen}
      embedded={embedded}
      quickActions={
        activeRun
          ? [
              { label: 'Summarize', prompt: 'Summarize this run' },
              { label: 'Why sent back?', prompt: 'Why was it sent back?' },
              { label: 'Ready to merge?', prompt: 'Is it ready to merge?' },
            ]
          : [
              { label: 'What needs me?', prompt: 'What needs me?' },
              { label: 'Stuck agents', prompt: 'Which agents are stuck?' },
              { label: 'Costs', prompt: 'What do my agents cost?' },
            ]
      }
      welcome={
        activeRun ? (
          <>
            Ask me about <strong>{activeRun.id}</strong>, or type <span className="text-style-code">reply: …</span>,{' '}
            <span className="text-style-code">pause</span>, or <span className="text-style-code">log issue: …</span>.
          </>
        ) : (
          <>
            Hi! I'm watching <strong>{counts.running}</strong> running runs; <strong>{counts.needYou}</strong> need you. Ask what needs you,
            or answer one directly with <span className="text-style-code">reply run-105: …</span>.
          </>
        )
      }
      messages={messages}
      inputLabel={`Ask ${managerName('agents')}`}
      inputPlaceholder={activeRun ? `Ask about ${activeRun.id}…` : 'Ask about your agents…'}
      onSend={send}
    />
  );
}
