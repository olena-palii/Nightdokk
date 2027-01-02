import { Terminal } from 'lucide-react';
import { localTime } from '@/domain/format';
import type { LogEntry } from '@/domain/sessionLog';
import { Message, Panel, TroubleNote } from '@/ui';

function ToolUse({ name, times }: { name: string; times: number }) {
  return (
    <div className="pl-9">
      <Panel className="flex items-center gap-2 bg-transparent px-2.5 py-1.5" role="group" aria-label={`Used ${name}`}>
        <Terminal size={14} aria-hidden className="shrink-0 text-text-muted" />
        <span className="shrink-0 text-style-label">Used</span>
        <code className="min-w-0 truncate text-style-code">{name}</code>
        {times > 1 && <span className="ml-auto shrink-0 text-style-caption tabular-nums">{times} times</span>}
      </Panel>
    </div>
  );
}

function LogRow({ author, entry }: { author: string; entry: LogEntry }) {
  switch (entry.kind) {
    case 'tool':
      return <ToolUse name={entry.name} times={entry.times} />;
    case 'answer':
      return (
        <Message author="You" mine meta={`${localTime(entry.at)} · Answer`}>
          {[entry.text, ...entry.files].join('\n')}
        </Message>
      );
    case 'question':
      return (
        <Message author={author} meta={`${localTime(entry.at)} · Question`}>
          {entry.text}
        </Message>
      );
    case 'note':
      return (
        <Message author="Nightdokk" meta={localTime(entry.at)}>
          <TroubleNote tone="quiet">{entry.text}</TroubleNote>
        </Message>
      );
  }
}

export function SessionLog({ author, log }: { author: string; log: readonly LogEntry[] }) {
  return log.map((entry) => <LogRow key={entry.id} author={author} entry={entry} />);
}
