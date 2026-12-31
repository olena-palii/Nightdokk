import { Download } from 'lucide-react';
import { useId, useRef } from 'react';

import { formatElapsed, formatUsage, runTotals } from '@/domain/format';
import { stepName } from '@/domain/stages';
import type { Run } from '@/domain/types';
import { runRole } from '@/domain/runReports';
import { Message, useFollowLatest, type TabItem } from '@/ui';
import { QuestionPrompt } from '@/features/agent-question/QuestionPrompt';
import { AgentIdentity } from '@/features/agent-identity/AgentIdentity';
import { PlanApproval } from '@/features/task-planning/PlanApproval';
import { ChatComposer } from './ChatComposer';
import { ChatLog } from './ChatLog';
import { conversationMarkdown } from '@/features/chat-export/exportChat';
import { useManagersStore } from '@/store/managers';
import { useRunsStore, type RunsStore } from '@/store/runs';
import type { DecideCall } from '@/features/agent-activity/ApprovalPrompt';
import { canWrite, wakesOnMessage } from '@/domain/sessions';
import { ChatFooter } from '@/features/chat-footer/ChatFooter';
import { useChatDraft } from '@/store/chatDrafts';

export function chatTab(run: Run, selected: boolean): TabItem<'chat'> {
  const { status, question } = run;
  const waits =
    !run.agentOf && !run.archived && status.state === 'waiting_input' && (question !== null || status.reason === 'plan_approval');
  return {
    id: 'chat',
    label: 'Chat',
    count: waits && !selected ? 1 : undefined,
  };
}

function ExportLink({ run, author }: { run: Run; author: string }) {
  return (
    <a
      download={`${run.id}-chat.md`}
      aria-label="Export the conversation as Markdown"
      title="Export the conversation as Markdown"
      href={`data:text/markdown;charset=utf-8,${encodeURIComponent(conversationMarkdown(run, author))}`}
      className="touch-target px-1.5 py-1 rounded-control text-text-muted hover:bg-hover hover:text-heading">
      <Download size={14} aria-hidden />
    </a>
  );
}

function ChatHeader({ run, session, author }: { run: Run; session: boolean; author: string }) {
  const showStage = !session && run.kind === 'orchestrator';
  return (
    <div
      aria-label="Current agent"
      className="run-chat-head flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-divider pb-3 @max-[30rem]:[&>span]:text-(length:--token-size-tiny)">
      <AgentIdentity run={run} understated />
      <span className="text-style-caption text-text-muted">
        {showStage && <>{stepName(run)} · </>}
        {run.contextPercent === null ? 'Context unavailable' : `${String(run.contextPercent)}% context`}
      </span>
      <span className="ml-auto text-style-caption text-text-faint tabular-nums">
        {run.agentOf && !run.steps.length ? null : `${formatUsage(runTotals(run))} · `}
        {formatElapsed(run.elapsedSec)}
      </span>
      <ExportLink run={run} author={author} />
    </div>
  );
}

function PlanDecision({ run }: { run: Run }) {
  const { approvePlan, requestPlanChange } = useRunsStore();
  if (run.planning?.state !== 'awaiting_approval') return null;
  return (
    <PlanApproval steps={run.planning.steps} onApprove={() => approvePlan(run.id)} onRequestChange={() => requestPlanChange(run.id)} />
  );
}

function chatAuthor(run: Run): string {
  if (run.agentOf) return run.agentOf.role;
  return run.kind === 'job' ? 'Session agent' : 'Coordinator';
}

function decideFor(run: Run, decide: RunsStore['decideToolCall']): DecideCall | undefined {
  return canWrite(run) ? (callId, approved, reason) => decide(run.id, callId, approved, reason) : undefined;
}

function approvalNote(run: Run): string | undefined {
  if (run.archived) return 'Not answered; the session is archived.';
  if (run.agentOf) return `Answer it in ${run.agentOf.runId}.`;
  const ours = (run.origin ?? 'nightdokk') === 'nightdokk';
  return ours && !canWrite(run) ? 'Not answered; the session ended.' : undefined;
}

export function RunChat({ run, session, onChanges }: { run: Run; session: boolean; onChanges: () => void }) {
  const { messageRun, replyToRun, decideToolCall } = useRunsStore();
  const chat = useChatDraft(run.id);
  const { draft, files, answer, correction, update } = chat;
  const follow = useFollowLatest(run.stream.length);
  const author = chatAuthor(run);
  const speaker = runRole(run) ?? author;
  const running = run.status.state === 'running';
  const input = useRef<HTMLTextAreaElement>(null);
  const promptId = useId();
  const pending = !run.archived && run.status.state === 'waiting_input' && run.question;

  const { managers, advice } = useManagersStore();
  const given = advice[run.id];
  const adviser = managers.find(({ id, archivedOn }) => id === given?.managerId && !archivedOn);

  const answering = Boolean(pending && !correction);
  const ready = answering ? Boolean(answer.trim()) : Boolean(draft.trim() || files.length);

  function send(interrupt: boolean): string | null {
    if (!ready) return null;
    if (!navigator.onLine) return 'You are offline, so nothing was sent. Your message is kept; send it again when you are back online.';
    follow.setReadingHistory(false);
    if (answering) {
      replyToRun(run.id, answer);
      update({ answer: '' });
      return null;
    }
    messageRun(run.id, draft, files, interrupt);
    update({ draft: '', files: [], correction: false });
    return null;
  }

  const question = pending && (
    <Message author={speaker} meta="Needs your answer">
      <QuestionPrompt
        question={pending}
        targetId={run.id}
        promptId={promptId}
        draft={answer}
        recommended={given && adviser ? { ...given, by: 'Manager' } : undefined}
        onSelect={(value) => {
          update({ answer: value, correction: false });
          input.current?.focus({ preventScroll: true });
        }}
      />
    </Message>
  );
  return (
    <section aria-label="Session chat" className="run-chat @container flex min-h-0 flex-1 flex-col gap-3">
      <ChatLog
        run={run}
        author={speaker}

        header={<ChatHeader run={run} session={session} author={author} />}
        follow={follow}
        question={question}
        approval={<PlanDecision run={run} />}
        onChanges={onChanges}
        answers={{ origin: run.origin, onDecide: decideFor(run, decideToolCall), note: approvalNote(run) }}
      />
      <div className="shrink-0" data-chat-footer>
        <ChatFooter
          run={run}
          composer={
            <ChatComposer
              runId={run.id}
              author={author}
              input={input}
              promptId={promptId}
              chat={chat}
              onSend={send}
              mode={{ answering, pending: Boolean(pending), running, finished: wakesOnMessage(run), ready }}
            />
          }
        />
      </div>
    </section>
  );
}
