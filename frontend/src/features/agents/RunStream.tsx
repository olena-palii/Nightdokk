import { useState } from 'react';
import { CopyButton } from './CopyButton';
import { formatAgo } from '@/domain/format';
import { eventTrouble, type TroubleTone } from '@/domain/runTrouble';
import type { Run, StageId, StreamEvent, StreamKind } from '@/domain/types';
import { Badge, cx, EmptyState, Select, type StatusTone, Panel } from '@/ui';

const STREAM_TONE: Record<StreamKind, StatusTone> = {
  bash: 'quiet',
  edit: 'run',
  read: 'quiet',
  think: 'quiet',
  todos: 'quiet',
  text: 'quiet',
  ask: 'attention',
  reply: 'review',
  message: 'review',
  warn: 'limit',
  error: 'danger',
  done: 'done',
};

const TROUBLE_ROWS: Record<TroubleTone, string> = {
  danger: 'border-l-(length:--token-line-width-accent) border-l-danger bg-danger-soft',
  attention: 'border-l-(length:--token-line-width-accent) border-l-attention bg-attention-soft',
  quiet: 'border-l-(length:--token-line-width-accent) border-l-border-strong bg-surface-muted',
};

const TROUBLE_CALLS: Record<TroubleTone, string> = { danger: 'failed', attention: 'needs approval', quiet: 'paused' };

function StreamRow({ event }: { event: StreamEvent }) {
  const trouble = eventTrouble(event);
  return (
    <li className={cx('flex items-start gap-2.5 px-3 py-2', trouble && TROUBLE_ROWS[trouble])}>
      <span className="shrink-0 pt-0.5 text-style-code text-text-faint tabular-nums">{event.at}</span>
      <Badge tone={trouble && trouble !== 'quiet' ? trouble : STREAM_TONE[event.kind]} className="shrink-0">
        {event.kind}
        {trouble && 'call' in event ? ` · ${TROUBLE_CALLS[trouble]}` : null}
      </Badge>
      <p className={cx('min-w-0 wrap-anywhere text-style-body', trouble && 'font-semibold text-heading')}>
        {event.text}
        {event.kind === 'message' &&
          event.files.map((file, i) => (
            <span className="block" key={i}>
              {file.name}
            </span>
          ))}
      </p>
    </li>
  );
}

export function RunStream({ run }: { run: Run }) {
  const [file, setFile] = useState<StageId | 'stream'>('stream');
  const stages = [...new Set(run.stream.map((event) => event.stage))];
  const events = file === 'stream' ? run.stream : run.stream.filter((event) => event.stage === file);
  const latest = events.at(-1);
  const live = run.status.state === 'running' && (file === 'stream' || file === run.stage);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select<StageId | 'stream'>
          aria-label="Log file"
          title={`artifacts/${run.id}/${file}.jsonl`}
          className="text-style-code"
          value={file}
          onChange={setFile}
          options={[{ value: 'stream', label: 'stream.jsonl' }, ...stages.map((stage) => ({ value: stage, label: `${stage}.jsonl` }))]}
        />
        {latest && <span className="text-style-caption text-text-muted">updated {formatAgo(latest.minutesAgo)}</span>}
        <div className="ml-auto flex items-center gap-2">
          <CopyButton
            key={file}
            label="Copy raw log"
            disabled={!events.length}
            getText={() => events.map(({ at, stage, kind, text }) => JSON.stringify({ at, stage, kind, text })).join('\n') + '\n'}
          />
          <Badge tone={live ? 'done' : 'quiet'}>{live ? 'Live' : 'Not streaming'}</Badge>
        </div>
      </div>
      {events.length === 0 ? (
        <EmptyState>No stream events recorded yet.</EmptyState>
      ) : (
        <Panel as="ul" aria-label="Stream events" className="divide-y divide-divider bg-transparent">
          {events.map((event, index) => (
            <StreamRow key={`${event.at}-${event.kind}-${String(index)}`} event={event} />
          ))}
        </Panel>
      )}
    </div>
  );
}
