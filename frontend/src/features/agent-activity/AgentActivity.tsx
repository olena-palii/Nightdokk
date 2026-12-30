import { Brain, Check, Circle, FilePen, FileText, Terminal } from 'lucide-react';
import type { AgentTodo, SessionOrigin, StreamEvent, ToolCall, ToolKind } from '@/domain/types';
import { Badge, InProgressIcon, cx, type StatusTone, Panel } from '@/ui';
import { ApprovalPrompt, type DecideCall } from './ApprovalPrompt';

const TOOL_ICON = { bash: Terminal, edit: FilePen, read: FileText } satisfies Record<ToolKind, unknown>;
const TOOL_LABEL: Record<ToolKind, string> = { bash: 'Ran', edit: 'Edited', read: 'Read' };

const CALL_STATUS: Record<ToolCall['status'], { label: string; tone: StatusTone }> = {
  awaiting_approval: { label: 'Needs approval', tone: 'attention' },
  denied: { label: 'Denied', tone: 'quiet' },
  running: { label: 'Running', tone: 'run' },
  done: { label: 'Done', tone: 'done' },
  error: { label: 'Failed', tone: 'danger' },
};

type ToolEvent = Extract<StreamEvent, { kind: ToolKind }>;
type ThinkEvent = Extract<StreamEvent, { kind: 'think' }>;

function duration(seconds: number | undefined) {
  return seconds === undefined ? null : `${String(seconds)} s`;
}

export interface ActivityAnswers {
  onDecide?: DecideCall;
  origin?: SessionOrigin;
  note?: string;
}

export function ToolCallBlock({ event, onDecide, origin, note }: { event: ToolEvent } & ActivityAnswers) {
  const call = event.call ?? { id: `${event.at}-${event.kind}`, status: 'done' };
  return (
    <div className="space-y-1.5">
      <ToolCallSummary event={event} call={call} />
      <ApprovalPrompt call={call} command={event.text} onDecide={onDecide} origin={origin} note={note} />
    </div>
  );
}

function ToolCallSummary({ event, call }: { event: ToolEvent; call: ToolCall }) {
  const Icon = TOOL_ICON[event.kind];
  const status = CALL_STATUS[call.status];
  const header = (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <Icon size={14} aria-hidden className="shrink-0 text-text-muted" />
      <span className="shrink-0 text-style-label">{TOOL_LABEL[event.kind]}</span>
      <code className="min-w-0 truncate text-style-code">{event.text}</code>
      <span className="ml-auto flex shrink-0 items-center gap-2">
        {duration(call.seconds) && <span className="text-style-caption tabular-nums">{duration(call.seconds)}</span>}
        <Badge tone={status.tone} className={cx(call.status === 'running' && 'animate-pulse')}>
          {status.label}
        </Badge>
      </span>
    </span>
  );
  if (!call.output) {
    return (
      <Panel className="flex items-center px-2.5 py-1.5 bg-transparent" role="group" aria-label={`${TOOL_LABEL[event.kind]} ${event.text}`}>
        {header}
      </Panel>
    );
  }
  return (
    <Panel
      as="details"
      open={call.status !== 'done'}
      className="group bg-transparent"
      aria-label={`${TOOL_LABEL[event.kind]} ${event.text}`}>
      <summary className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5">{header}</summary>
      {event.kind === 'bash' ? (
        <TerminalOutput command={event.text} output={call.output} status={call.status} />
      ) : (
        <pre className="max-h-60 overflow-auto border-t border-divider bg-surface-muted px-3 py-2 text-style-code whitespace-pre-wrap">
          {call.output}
        </pre>
      )}
    </Panel>
  );
}

function TerminalOutput({ command, output, status }: { command: string; output: string; status: ToolCall['status'] }) {
  return (
    <pre
      aria-label="Terminal output"
      data-note={status === 'error' ? 'danger' : undefined}
      className={cx(
        'max-h-72 overflow-auto border-t px-3 py-2 text-style-code whitespace-pre-wrap',
        'border-border bg-heading text-surface',
        status === 'error' && 'side-edge',
      )}>
      <span className="text-surface-subtle">$ </span>
      {command}
      {'\n'}
      {output}
      {status === 'running' && (
        <span aria-hidden className="animate-pulse">
          ▋
        </span>
      )}
    </pre>
  );
}

export function ThinkingBlock({ event }: { event: ThinkEvent }) {
  const took = duration(event.seconds);
  return (
    <details className="px-1">
      <summary className="flex cursor-pointer items-center gap-2 text-style-caption">
        <Brain size={14} aria-hidden />
        {took ? `Thought for ${took}` : 'Thought'}
      </summary>
      <p className="mt-1 border-l-(length:--token-line-width-quote) border-border pl-3 text-style-label text-text-secondary">
        {event.text}
      </p>
    </details>
  );
}

const TODO_ICON = { pending: Circle, in_progress: InProgressIcon, done: Check } satisfies Record<AgentTodo['status'], unknown>;
const TODO_LABEL: Record<AgentTodo['status'], string> = { pending: 'To do', in_progress: 'In progress', done: 'Done' };

export function TodoList({ todos }: { todos: readonly AgentTodo[] }) {
  const done = todos.filter((todo) => todo.status === 'done').length;
  return (
    <Panel as="section" className="px-3 py-2 bg-transparent" aria-label="Agent task list">
      <h4 className="mb-1 flex items-center justify-between text-style-label">
        Task list
        <span className="text-style-caption tabular-nums">
          {done}/{todos.length}
        </span>
      </h4>
      <ul className="space-y-1">
        {todos.map((todo) => {
          const Icon = TODO_ICON[todo.status];
          return (
            <li key={todo.title} className="flex items-start gap-2 text-style-label">
              <Icon
                size={14}
                aria-label={TODO_LABEL[todo.status]}
                className={cx(
                  'mt-0.5 shrink-0',
                  todo.status === 'done' ? 'text-success-text' : todo.status === 'in_progress' ? 'text-accent' : 'text-text-faint',
                )}
              />
              <span className={cx(todo.status === 'done' && 'text-text-muted line-through')}>{todo.title}</span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

export function ActivityBlock({ event, ...answers }: { event: StreamEvent } & ActivityAnswers) {
  switch (event.kind) {
    case 'bash':
    case 'edit':
    case 'read':
      return <ToolCallBlock event={event} {...answers} />;
    case 'think':
      return <ThinkingBlock event={event} />;
    case 'todos':
      return <TodoList todos={event.todos} />;
    default:
      return null;
  }
}
