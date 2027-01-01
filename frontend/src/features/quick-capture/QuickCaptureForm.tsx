import { Check, X } from 'lucide-react';
import { useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { Glyph, Input, addAttachments, cx, focusRing } from '@/ui';

export interface QuickCaptureFormProps {
  onCapture: (text: string, images: readonly File[]) => void | Promise<void>;
  placeholder?: string;
  pictures?: boolean;
}

const onlyImages = (files: Iterable<File>) => [...files].filter((file) => file.type.startsWith('image/'));

function PendingImages({ count, onClear }: { count: number; onClear: () => void }) {
  if (count === 0) return null;
  const label = `${String(count)} ${count === 1 ? 'picture' : 'pictures'}`;
  return (
    <button
      type="button"
      onClick={onClear}
      aria-label={`Remove ${label}`}
      title={`Remove ${label}`}
      className={cx(
        'absolute inset-y-1 right-2 inline-flex cursor-pointer items-center gap-0.5 bg-surface-subtle px-1.5 rounded-badge text-style-caption text-text-secondary hover:text-text',
        focusRing,
      )}>
      {count}
      <X size={12} aria-hidden />
    </button>
  );
}

const notSaved = (error: unknown) => `Not saved: ${error instanceof Error ? error.message : 'the request failed.'}`;

export function QuickCaptureForm({ onCapture, placeholder = 'Capture to inbox…', pictures = true }: QuickCaptureFormProps) {
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState('');
  const [images, setImages] = useState<File[]>([]);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const written = useRef('');

  const addImages = (incoming: File[]) => {
    if (!pictures || incoming.length === 0) return;
    const { files, problem: why } = addAttachments(images, incoming);
    setImages(files);
    setProblem(why);
    setSaved(false);
  };
  const onPaste = (event: ClipboardEvent) => {
    const pasted = onlyImages(event.clipboardData.files);
    if (!pictures || pasted.length === 0) return;
    event.preventDefault();
    addImages(pasted);
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    addImages(onlyImages(event.dataTransfer.files));
  };
  const empty = !draft.trim() && images.length === 0;
  const showSaved = (sent: string) => {
    setImages([]);
    setProblem(null);
    if (written.current !== sent) return;
    setDraft('');
    setSaved(true);
  };
  const save = () => {
    const sent = draft;
    const pending = onCapture(sent.trim(), images);
    if (!pending) {
      showSaved(sent);
      return;
    }
    setSaving(true);
    setProblem(null);
    void pending
      .then(
        () => showSaved(sent),
        (error: unknown) => setProblem(notSaved(error)),
      )
      .finally(() => setSaving(false));
  };

  return (
    <form
      className="relative"
      onDragOver={(event) => event.preventDefault()}
      onDrop={onDrop}
      onSubmit={(event) => {
        event.preventDefault();
        if (!empty && !saving) save();
      }}>
      <Input
        aria-label="Capture to inbox"
        placeholder={saved ? 'Saved to inbox' : placeholder}
        onBlur={() => setSaved(false)}
        onPaste={onPaste}
        value={draft}
        onChange={(event) => {
          setSaved(false);
          written.current = event.target.value;
          setDraft(event.target.value);
        }}
        className={cx('w-56 pl-9', images.length > 0 ? 'pr-16' : 'pr-2')}
      />
      <PendingImages
        count={images.length}
        onClear={() => {
          setImages([]);
          setProblem(null);
        }}
      />
      <button type="submit" className="post-button" aria-label="Save to inbox" disabled={empty || saving}>
        {saved ? <Check size={18} aria-hidden /> : <Glyph name="capture" size={18} />}
      </button>
      <span role="status" className="sr-only">
        {saved ? 'Saved to inbox' : ''}
      </span>
      {problem ? (
        <p role="alert" className="absolute top-full right-0 mt-1 w-64 text-style-caption text-danger-text">
          {problem}
        </p>
      ) : null}
    </form>
  );
}
