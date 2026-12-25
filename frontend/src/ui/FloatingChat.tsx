import { CrewPortrait, type CrewMember } from './CrewPortrait';
import { Download, Send, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Badge, type StatusTone } from './Badge';
import { Button } from './Button';
import { ChatInput } from './ChatInput';
import { Attachment, Message } from './ChatMessage';
import { ChatScroll, useFollowLatest } from './ChatScroll';
import { Chip } from './Chip';
import { Markdown } from './Markdown';
import { cx, focusRing } from './cx';
import { useManagerDock } from './ManagerDock';
import { ManagerWindow } from './ManagerWindow';

export interface FloatingChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  at?: string;
  files?: readonly File[];
}

export interface FloatingChatQuickAction {
  label: string;
  prompt: string;
}

export interface FloatingChatProps {
  title: string;
  subtitle: string;
  member: CrewMember;
  badgeLabel?: string;
  badgeTone?: StatusTone;
  unreadCount?: number;
  quickActions: readonly FloatingChatQuickAction[];
  welcome: ReactNode;
  messages: readonly FloatingChatMessage[];
  inputLabel: string;
  inputPlaceholder: string;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  embedded?: boolean;
  onSend: (prompt: string, files: File[]) => void;
}

function chatMarkdown(title: string, messages: readonly FloatingChatMessage[]): string {
  const lines = messages.map((message) => {
    const who = message.sender === 'user' ? 'You' : title;
    const files = (message.files ?? []).map((file) => `\n- Attached: ${file.name}`).join('');
    return `**${who}**${message.at ? ` · ${message.at}` : ''}\n\n${message.text}${files}`;
  });
  return [`# ${title}`, ...lines].join('\n\n') + '\n';
}

function useCloseOnEscape(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      close();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, close]);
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
  const isOpen = open ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (open === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  useCloseOnEscape(isOpen && !embedded, () => setOpen(false));
  useEffect(() => {
    if (wasOpen.current && !isOpen) launcher.current?.focus();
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

export function FloatingChat({ open, defaultOpen, onOpenChange, embedded = false, onSend, ...view }: FloatingChatProps) {
  const [draft, setDraft] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const { isOpen, setOpen, launcher } = useManagerState({ open, defaultOpen, onOpenChange, embedded });

  const send = (text: string, attached: File[]) => {
    const trimmed = text.trim();
    if (!trimmed && attached.length === 0) return;
    onSend(trimmed, attached);
    if (text === draft) {
      setDraft('');
      setFiles([]);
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
            anchor={launcher}
            draft={draft}
            files={files}
            onDraftChange={setDraft}
            onFilesChange={setFiles}
            onSend={send}
            onClose={() => setOpen(false)}
          />
        ) : null
      }
      opener={
        embedded && isOpen ? null : (
          <ChatLauncher
            ref={launcher}
            member={view.member}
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

type ChatView = Omit<FloatingChatProps, 'open' | 'defaultOpen' | 'onOpenChange' | 'embedded' | 'onSend'>;

function ChatDialog({
  view,
  embedded,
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
  anchor: RefObject<HTMLElement | null>;
  draft: string;
  files: File[];
  onDraftChange: (draft: string) => void;
  onFilesChange: (files: File[]) => void;
  onSend: (text: string, files: File[]) => void;
  onClose: () => void;
}) {
  const content = (
    <>
      <ChatHeader {...view} onClose={onClose} />
      <QuickActionChips quickActions={view.quickActions} onSend={(prompt) => onSend(prompt, [])} />
      <MessageLog title={view.title} member={view.member} welcome={view.welcome} messages={view.messages} />
      <div className="border-t border-divider p-2.5">
        <ChatInput
          label={view.inputLabel}
          placeholder={view.inputPlaceholder}
          value={draft}
          onChange={onDraftChange}
          onSubmit={() => onSend(draft, files)}
          attachments={{ files, onChange: onFilesChange }}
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
      <ManagerWindow anchor={anchor} label={view.title}>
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
  subtitle,
  member,
  badgeLabel,
  badgeTone = 'run',
  messages,
  onClose,
}: Pick<FloatingChatProps, 'title' | 'subtitle' | 'member' | 'badgeLabel' | 'badgeTone' | 'messages'> & {
  onClose: () => void;
}) {
  return (
    <div className="manager-head flex items-center justify-between gap-2 border-b border-divider bg-surface-subtle px-3.5 py-2.5 select-none">
      <div className="flex min-w-0 items-center gap-2">
        <CrewPortrait member={member} />
        <div className="min-w-0">
          <div className="text-style-label truncate">{title}</div>
          <div className="manager-subtitle text-style-caption">
            <span>{subtitle}</span>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1">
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
            href={`data:text/markdown;charset=utf-8,${encodeURIComponent(chatMarkdown(title, messages))}`}
            className={cx('p-1 rounded-control text-text-muted hover:bg-hover hover:text-heading', focusRing)}>
            <Download size={14} aria-hidden />
          </a>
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
  onSend,
}: {
  quickActions: readonly FloatingChatQuickAction[];
  onSend: (prompt: string) => void;
}) {
  if (quickActions.length === 0) return null;
  return (
    <div className="manager-chips flex flex-wrap gap-1.5 border-b border-divider px-3 py-2 select-none">
      {quickActions.map((action) => (
        <Chip key={action.label} onClick={() => onSend(action.prompt)}>
          {action.label}
        </Chip>
      ))}
    </div>
  );
}

function MessageLog({ title, member, welcome, messages }: Pick<FloatingChatProps, 'title' | 'member' | 'welcome' | 'messages'>) {
  const follow = useFollowLatest(messages.length);
  return (
    <ChatScroll follow={follow} frameClassName="min-h-0 flex-1" className="h-full px-3 py-2.5">
      <Message author={title} member={member}>
        {welcome}
      </Message>
      {messages.map((message) => (
        <Message
          key={message.id}
          author={message.sender === 'user' ? 'You' : title}
          member={message.sender === 'user' ? null : member}
          meta={message.at}>
          {message.sender === 'assistant' ? <Markdown>{message.text}</Markdown> : message.text}
          {(message.files ?? []).map((file, index) => (
            <Attachment key={index} file={file} />
          ))}
        </Message>
      ))}
    </ChatScroll>
  );
}

function ChatLauncher({
  ref,
  title,
  member,
  unreadCount = 0,
  expanded,
  onOpen,
}: Pick<FloatingChatProps, 'title' | 'member' | 'unreadCount'> & { expanded: boolean; onOpen: () => void; ref: Ref<HTMLButtonElement> }) {
  return (
    <button
      type="button"
      ref={ref}
      data-member={member}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      aria-label={`Open ${title}`}
      onClick={onOpen}
      className={cx(
        'chat-launcher inline-flex items-center gap-2 border rounded-control border-(--token-button-edge) bg-surface-elevated px-3 py-1.5 text-style-label text-heading transition-colors hover:bg-hover cursor-pointer',
        focusRing,
      )}>
      <CrewPortrait member={member} />
      <span>{title}</span>
      {unreadCount > 0 ? (
        <span
          aria-label={`${String(unreadCount)} waiting`}
          className="bg-attention-soft px-1.5 rounded-badge py-0.25 text-style-caption font-medium tabular-nums text-attention-text">
          {unreadCount}
        </span>
      ) : null}
    </button>
  );
}
