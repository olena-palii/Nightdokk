import { AgentIcon } from './AgentIcon';
import { Portrait } from './Portrait';
import { Download, Maximize2, Minimize2, Send, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Badge, CountBadge, type StatusTone } from './Badge';
import { Button } from './Button';
import { ChatInput } from './ChatInput';
import { Attachment, Message, SystemMessage } from './ChatMessage';
import { ChatScroll, useFollowLatest } from './ChatScroll';
import { Chip } from './Chip';
import { Markdown } from './Markdown';
import { cx, focusRing } from './cx';
import { useManagerDock } from './ManagerDock';
import { ManagerWindow } from './ManagerWindow';
import { useOverlay } from './overlayStack';

export interface FloatingChatEvent {
  text: string;
  href?: string;
}

export interface FloatingChatMessage {
  id: string;
  sender: 'user' | 'assistant' | 'system';
  text: string;
  at?: string;
  files?: readonly File[];
  events?: readonly FloatingChatEvent[];
}

export interface FloatingChatQuickAction {
  label: string;
  prompt: string;
}

export interface FloatingChatDraft {
  draft: string;
  files: File[];
  update: (patch: { draft?: string; files?: File[] }) => void;
}

export interface FloatingChatProps {
  title: string;
  picker?: ReactNode;
  kept?: FloatingChatDraft;
  author?: string;
  subtitle?: string;
  emoji?: string;
  badgeLabel?: string;
  badgeTone?: StatusTone;
  unreadCount?: number;
  quickActions: readonly FloatingChatQuickAction[];
  welcome: ReactNode;
  messages: readonly FloatingChatMessage[];
  inputLabel: string;
  inputPlaceholder: string;
  inputNote?: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  embedded?: boolean;
  docked?: boolean;
  launcher?: boolean;
  onSend: (prompt: string, files: File[]) => void;
}

function chatMarkdown(title: string, author: string, messages: readonly FloatingChatMessage[]): string {
  const lines = messages.map((message) => {
    if (message.sender === 'system') {
      const events = (message.events ?? []).map((event) => `\n- ${event.text}`).join('');
      return `${message.text}\n${events}`;
    }
    const who = message.sender === 'user' ? 'You' : author;
    const files = (message.files ?? []).map((file) => `\n- Attached: ${file.name}`).join('');
    return `**${who}**${message.at ? ` · ${message.at}` : ''}\n\n${message.text}${files}`;
  });
  return [`# ${title}`, ...lines].join('\n\n') + '\n';
}

function withSuggestion(draft: string, prompt: string, actions: readonly FloatingChatQuickAction[]): string {
  const own = draft.trim();
  return own === '' || actions.some((action) => action.prompt === own) ? prompt : `${own}\n${prompt}`;
}

function useManagerState({
  open,
  defaultOpen,
  onOpenChange,
  embedded,
}: Pick<FloatingChatProps, 'open' | 'defaultOpen' | 'onOpenChange' | 'embedded'>) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen ?? false);
  const launcher = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const isOpen = open ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (open === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  useOverlay(isOpen && !embedded, () => setOpen(false));
  useEffect(() => {
    if (isOpen && !wasOpen.current) opener.current = document.activeElement as HTMLElement | null;
    if (wasOpen.current && !isOpen && document.activeElement === document.body) (launcher.current ?? opener.current)?.focus();
    wasOpen.current = isOpen;
  }, [isOpen]);
  return { isOpen, setOpen, launcher };
}

function Placed({ embedded, chat, opener }: { embedded: boolean; chat: ReactNode; opener: ReactNode }) {
  const dock = useManagerDock();
  if (embedded) return <div className="w-full max-w-xl">{chat ?? opener}</div>;
  const launcher = dock?.launcher ?? null;
  return (
    <>
      {launcher ? createPortal(opener, launcher) : opener}
      {chat}
    </>
  );
}

function useDockAnchor(): RefObject<HTMLElement | null> {
  const launcher = useManagerDock()?.launcher ?? null;
  return useMemo(() => ({ current: launcher }), [launcher]);
}

function useOwnDraft(): FloatingChatDraft {
  const [own, setOwn] = useState<{ draft: string; files: File[] }>({ draft: '', files: [] });
  return { ...own, update: (patch) => setOwn((current) => ({ ...current, ...patch })) };
}

export function FloatingChat({
  open,
  defaultOpen,
  onOpenChange,
  embedded = false,
  docked = false,
  launcher: withLauncher = true,
  onSend,
  kept,
  ...view
}: FloatingChatProps) {
  const own = useOwnDraft();
  const { draft, files, update } = kept ?? own;
  const { isOpen, setOpen, launcher } = useManagerState({ open, defaultOpen, onOpenChange, embedded });
  const dock = useDockAnchor();

  const send = (text: string, attached: File[]) => {
    const trimmed = text.trim();
    if (!trimmed && attached.length === 0) return;
    onSend(trimmed, attached);
    if (text === draft) {
      update({ draft: '', files: [] });
    }
  };

  return (
    <Placed
      embedded={embedded}
      chat={
        isOpen ? (
          <ChatDialog
            view={view}
            embedded={embedded}
            docked={docked}
            anchor={withLauncher ? launcher : dock}
            draft={draft}
            files={files}
            onDraftChange={(next) => update({ draft: next })}
            onFilesChange={(next) => update({ files: next })}
            onSend={send}
            onClose={() => setOpen(false)}
          />
        ) : null
      }
      opener={
        !withLauncher || (embedded && isOpen) ? null : (
          <ChatLauncher
            ref={launcher}
            emoji={view.emoji}
            title={view.title}
            unreadCount={view.unreadCount}
            expanded={isOpen}
            onOpen={() => setOpen(!isOpen)}
          />
        )
      }
    />
  );
}

type ChatView = Omit<FloatingChatProps, 'open' | 'defaultOpen' | 'onOpenChange' | 'embedded' | 'docked' | 'launcher' | 'onSend' | 'kept'>;

function ChatDialog({
  view,
  embedded,
  docked,
  anchor,
  draft,
  files,
  onDraftChange,
  onFilesChange,
  onSend,
  onClose,
}: {
  view: ChatView;
  embedded: boolean;
  docked: boolean;
  anchor: RefObject<HTMLElement | null>;
  draft: string;
  files: File[];
  onDraftChange: (draft: string) => void;
  onFilesChange: (files: File[]) => void;
  onSend: (text: string, files: File[]) => void;
  onClose: () => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [full, setFull] = useState(false);
  const fullScreen = embedded ? undefined : { on: full, toggle: () => setFull(!full) };
  const suggest = (prompt: string) => {
    onDraftChange(withSuggestion(draft, prompt, view.quickActions));
    input.current?.focus();
  };
  const content = (
    <>
      <ChatHeader {...view} fullScreen={fullScreen} onClose={onClose} />
      <QuickActionChips quickActions={view.quickActions} onChoose={suggest} />
      <MessageLog author={view.author ?? view.title} welcome={view.welcome} messages={view.messages} />
      <div className="border-t border-divider p-2.5">
        <ChatInput
          inputRef={input}
          label={view.inputLabel}
          placeholder={view.inputPlaceholder}
          value={draft}
          onChange={onDraftChange}
          onSubmit={() => onSend(draft, files)}
          attachments={{ files, onChange: onFilesChange }}
          note={view.inputNote}
          actions={
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={!draft.trim() && files.length === 0}
              onClick={() => onSend(draft, files)}>
              <Send size={14} />
              Send
            </Button>
          }
        />
      </div>
    </>
  );
  if (!embedded) {
    return (
      <ManagerWindow anchor={anchor} label={view.title} full={full} docked={docked} onResize={() => setFull(false)}>
        {content}
      </ManagerWindow>
    );
  }
  return (
    <div
      role="dialog"
      aria-label={view.title}
      className="flex h-[36rem] flex-col overflow-hidden border rounded-overlay border-border bg-surface-elevated shadow-overlay">
      {content}
    </div>
  );
}

function ChatHeader({
  title,
  picker,
  author = title,
  subtitle,
  emoji,
  badgeLabel,
  badgeTone = 'run',
  messages,
  fullScreen,
  onClose,
}: Pick<FloatingChatProps, 'title' | 'author' | 'picker' | 'subtitle' | 'emoji' | 'badgeLabel' | 'badgeTone' | 'messages'> & {
  fullScreen: { on: boolean; toggle: () => void } | undefined;
  onClose: () => void;
}) {
  return (
    <div className="manager-head flex items-center justify-between gap-2 border-b border-divider bg-surface-subtle px-3.5 py-2.5 select-none">
      <div className="flex min-w-0 items-center gap-2">
        {picker ?? (
          <>
            {emoji ? <Portrait emoji={emoji} /> : <AgentIcon />}
            <div className="min-w-0">
              <div className="text-style-label truncate">{title}</div>
              <div className="manager-subtitle text-style-caption">
                <span>{subtitle}</span>
              </div>
            </div>
          </>
        )}
      </div>
      <div className="manager-actions flex items-center gap-1">
        {badgeLabel ? (
          <Badge tone={badgeTone} className="manager-badge">
            {badgeLabel}
          </Badge>
        ) : null}
        {messages.length > 0 && (
          <a
            download={`${title.toLowerCase().replaceAll(' ', '-')}-chat.md`}
            aria-label="Export the conversation as Markdown"
            title="Export the conversation as Markdown"
            href={`data:text/markdown;charset=utf-8,${encodeURIComponent(chatMarkdown(title, author, messages))}`}
            className={cx('p-1 rounded-control text-text-muted hover:bg-hover hover:text-heading', focusRing)}>
            <Download size={14} aria-hidden />
          </a>
        )}
        {fullScreen && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Full screen for ${title}`}
            aria-pressed={fullScreen.on}
            title={fullScreen.on ? 'Return to the former size' : 'Full screen'}
            onClick={fullScreen.toggle}>
            {fullScreen.on ? <Minimize2 size={14} aria-hidden /> : <Maximize2 size={14} aria-hidden />}
          </Button>
        )}
        <Button variant="ghost" size="sm" aria-label={`Close ${title}`} onClick={onClose}>
          <X size={14} aria-hidden />
        </Button>
      </div>
    </div>
  );
}

function QuickActionChips({
  quickActions,
  onChoose,
}: {
  quickActions: readonly FloatingChatQuickAction[];
  onChoose: (prompt: string) => void;
}) {
  if (quickActions.length === 0) return null;
  return (
    <div className="manager-chips flex flex-wrap gap-1.5 border-b border-divider px-3 py-2 select-none">
      {quickActions.map((action) => (
        <Chip key={action.label} onClick={() => onChoose(action.prompt)}>
          {action.label}
        </Chip>
      ))}
    </div>
  );
}

function MessageLog({ author, welcome, messages }: Pick<FloatingChatProps, 'welcome' | 'messages'> & { author: string }) {
  const follow = useFollowLatest(messages.length);
  return (
    <ChatScroll follow={follow} frameClassName="min-h-0 flex-1" className="h-full px-3 py-2.5">
      <Message author={author}>{welcome}</Message>
      {messages.map((message) =>
        message.sender === 'system' ? (
          <SystemMessage key={message.id} events={message.events ?? []}>
            {message.text}
          </SystemMessage>
        ) : (
          <Message key={message.id} author={message.sender === 'user' ? 'You' : author} mine={message.sender === 'user'} meta={message.at}>
            {message.sender === 'assistant' ? <Markdown>{message.text}</Markdown> : message.text}
            {(message.files ?? []).map((file, index) => (
              <Attachment key={index} file={file} />
            ))}
          </Message>
        ),
      )}
    </ChatScroll>
  );
}

function ChatLauncher({
  ref,
  title,
  emoji,
  unreadCount = 0,
  expanded,
  onOpen,
}: Pick<FloatingChatProps, 'title' | 'emoji' | 'unreadCount'> & { expanded: boolean; onOpen: () => void; ref: Ref<HTMLButtonElement> }) {
  return (
    <button
      type="button"
      ref={ref}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      aria-label={`Open ${title}`}
      onClick={onOpen}
      className={cx(
        'chat-launcher inline-flex items-center gap-2 border rounded-control border-(--token-button-edge) bg-surface-elevated px-3 py-1.5 text-style-label text-heading transition-colors hover:bg-hover cursor-pointer',
        focusRing,
      )}>
      {emoji ? <Portrait emoji={emoji} small /> : <AgentIcon frame="plain" />}
      <span className="truncate">{title}</span>
      {unreadCount > 0 ? (
        <span aria-label={`${String(unreadCount)} waiting`}>
          <CountBadge count={unreadCount} tone="attention" ariaHidden />
        </span>
      ) : null}
    </button>
  );
}
