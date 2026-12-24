import { Paperclip, X } from 'lucide-react';
import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { addAttachments } from './attachments';
import { AutoGrowTextArea } from './AutoGrowTextArea';
import { Button } from './Button';
import { Attachment } from './ChatMessage';
import { cx } from './cx';
import { DictationButton, appendDictation } from './Dictation';

export interface ChatInputFiles {
  files: readonly File[];
  onChange: (files: File[]) => void;
  onAdded?: () => void;
}

export interface ChatInputProps {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  attachments?: ChatInputFiles;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  describedBy?: string;
  problem?: string | null;
  actions: ReactNode;
  note?: ReactNode;
}

function AttachedFiles({ attachments }: { attachments: ChatInputFiles }) {
  const { files, onChange } = attachments;
  return files.map((file, index) => (
    <div key={index} className="flex items-center gap-2">
      <Attachment file={file} />
      <Button variant="ghost" size="sm" aria-label={`Remove ${file.name}`} onClick={() => onChange(files.filter((_, i) => i !== index))}>
        <X size={14} />
      </Button>
    </div>
  ));
}

function useAttach(attachments: ChatInputFiles | undefined) {
  const [problem, setProblem] = useState<string | null>(null);
  const attach = (incoming: readonly File[]) => {
    if (!attachments || incoming.length === 0) return;
    const result = addAttachments(attachments.files, incoming);
    attachments.onAdded?.();
    attachments.onChange(result.files);
    setProblem(result.problem);
  };
  return { problem, attach };
}

export function ChatInput(props: ChatInputProps) {
  const { label, placeholder, value, onChange, onSubmit, attachments, inputRef, describedBy, problem, actions, note } = props;
  const { problem: fileProblem, attach } = useAttach(attachments);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const shownProblem = problem ?? fileProblem;
  return (
    <div
      className={cx('chat-input space-y-2', dragging && 'outline-2 outline-dashed outline-highlight-border')}
      onDragOver={(event) => {
        if (!attachments || !event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        if (!attachments) return;
        event.preventDefault();
        setDragging(false);
        attach(Array.from(event.dataTransfer.files));
      }}>
      <AutoGrowTextArea
        ref={inputRef}
        className="block"
        aria-label={label}
        aria-describedby={describedBy}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onSubmit();
          }
          if (event.key === 'Backspace' && attachments && !value && attachments.files.length > 0) {
            event.preventDefault();
            attachments.onChange(attachments.files.slice(0, -1));
          }
        }}
        onPaste={(event) => {
          const pasted = Array.from(event.clipboardData.files);
          if (!attachments || pasted.length === 0) return;
          event.preventDefault();
          attach(pasted);
        }}
      />
      {attachments && <AttachedFiles attachments={attachments} />}
      {shownProblem && (
        <p role="alert" className="text-style-caption text-danger-text">
          {shownProblem}
        </p>
      )}
      <div className="chat-input-bar flex flex-wrap items-center gap-1">
        <input
          hidden
          type="file"
          multiple
          ref={picker}
          aria-label="Chat attachments"
          onChange={(event) => {
            attach(Array.from(event.target.files ?? []));
            event.target.value = '';
          }}
        />
        <DictationButton onText={(text) => onChange(appendDictation(value, text))} />
        {attachments && (
          <Button size="sm" variant="ghost" aria-label="Attach" onClick={() => picker.current?.click()}>
            <Paperclip size={14} />
            <span className="chat-attach-label">Attach</span>
          </Button>
        )}
        {note ? <span className="chat-input-note text-style-caption">{note}</span> : null}
        <div className="ml-auto flex flex-wrap items-center gap-1">{actions}</div>
      </div>
    </div>
  );
}
