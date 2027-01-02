import { modelEffortText } from '@/features/agent-identity/AgentIdentity';
import { type Run, type StreamEvent, type StreamKind } from '@/domain/types';
import { roleName } from '@/domain/runMessages';

type EventOf<K extends StreamKind> = StreamEvent & { kind: K };
type Formatter<K extends StreamKind> = (event: EventOf<K>, author: string, time: string) => string;

const attached = (files: readonly File[] = []) => files.map((file) => `\n\n📎 ${file.name}`).join('');

const said = (who: string, time: string, text: string, note?: string) => `**${who}** · ${time}${note ? ` · ${note}` : ''}\n\n${text}`;

const FORMATS: { [K in StreamKind]: Formatter<K> } = {
  message: (event, _author, time) =>
    said(event.from ? `${event.from.name} · ${roleName(event.from)}` : 'You', time, event.text + attached(event.files)),
  reply: (event, _author, time) => said('You', time, event.text + attached(event.files), 'Answer'),
  ask: (event, author, time) => said(author, time, event.text, 'Question'),
  text: (event, author, time) => said(author, time, event.text),
  done: (event, author, time) => said(author, time, event.text),
  error: (event, author, time) => said(author, time, event.text),
  warn: (event) => `_${event.text}_`,
  bash: (event) => `\`\`\`console\n$ ${event.text}${event.call?.output ? `\n${event.call.output}` : ''}\n\`\`\``,
  edit: (event) => `_Edited \`${event.text}\`_`,
  read: (event) => `_Read \`${event.text}\`_`,
  think: (event) => `> ${event.text.replace(/\n/g, '\n> ')}`,
  todos: (event) => event.todos.map((todo) => `- [${todo.status === 'done' ? 'x' : ' '}] ${todo.title}`).join('\n'),
};

function eventMarkdown(event: StreamEvent, author: string): string {
  const format = FORMATS[event.kind] as Formatter<StreamKind>;
  return format(event, author, event.at.slice(0, 5));
}

export function conversationMarkdown(run: Run, author: string): string {
  const header = `# ${run.title}\n\n${run.id} · ${author} · ${modelEffortText(run)}`;
  const task = run.agentOf?.task;
  const opening = task ? [`**Nightdokk** · Task\n\n${task}`] : [`**You** · Task\n\n${run.title}`, `**${author}**\n\n${run.review.summary}`];
  const events = run.stream.map((event) => eventMarkdown(event, author));
  return [header, ...opening, ...events].join('\n\n---\n\n') + '\n';
}
