import { Check, X } from 'lucide-react';
import { useEffect, useState, type ClipboardEvent, type DragEvent } from 'react';
import { Glyph, Input, addAttachments, cx, focusRing } from '@/ui';

export interface QuickCaptureFormProps {
  onCapture: (text: string, images: readonly File[]) => void;
  placeholder?: string;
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

export function QuickCaptureForm({ onCapture, placeholder = 'Capture to inbox…' }: QuickCaptureFormProps) {
  const [draft, setDraft] = useState('');
  const [images, setImages] = useState<File[]>([]);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const addImages = (incoming: File[]) => {
    if (incoming.length === 0) return;
    const { files, problem: why } = addAttachments(images, incoming);
    setImages(files);
    setProblem(why);
    setSaved(false);
  };
  const onPaste = (event: ClipboardEvent) => {
    const pasted = onlyImages(event.clipboardData.files);
    if (pasted.length === 0) return;
    event.preventDefault();
    addImages(pasted);
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    addImages(onlyImages(event.dataTransfer.files));
  };
  const empty = !draft.trim() && images.length === 0;

  return (
    <form
      className="relative"
      onDragOver={(event) => event.preventDefault()}
      onDrop={onDrop}
      onSubmit={(event) => {
        event.preventDefault();
        if (empty) return;
        onCapture(draft.trim(), images);
        setDraft('');
        setImages([]);
        setProblem(null);
        setSaved(true);
      }}>
      <Input
        aria-label="Capture to inbox"
        placeholder={saved ? 'Saved to inbox' : placeholder}
        onBlur={() => setSaved(false)}
        onPaste={onPaste}
        value={draft}
        onChange={(event) => {
          setSaved(false);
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
      <button type="submit" className="post-button" aria-label="Save to inbox" disabled={empty}>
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

const TRANSFER_KEY = 'nightdokk:prototype-inbox-transfer';

export function InboxTransfer() {
  const [error, setError] = useState(false);
  return (
    <form
      className="relative"
      onSubmit={(event) => {
        event.preventDefault();
        const text = new FormData(event.currentTarget).get('idea');
        if (typeof text !== 'string' || !text.trim()) return;
        try {
          window.sessionStorage.setItem(TRANSFER_KEY, text.trim());
        } catch {
          setError(true);
          return;
        }
        window.location.assign('/prototype.html#/inbox');
      }}>
      <Input
        name="idea"
        aria-label="Send to prototype inbox"
        placeholder="Send to prototype inbox…"
        className="w-full pl-9 pr-2"
        required
      />
      <button type="submit" className="post-button" aria-label="Open in prototype inbox">
        <Glyph name="capture" size={18} />
      </button>
      <small className="absolute top-full right-0 mt-1 bg-surface px-2 text-style-caption" role={error ? 'alert' : undefined}>
        {error ? 'Browser storage unavailable. Nothing sent.' : 'Prototype · clears on reload'}
      </small>
    </form>
  );
}

export function useInboxTransfer(capture: (text: string) => void) {
  useEffect(() => {
    if (window.location.hash !== '#/inbox') return;
    const text = window.sessionStorage.getItem(TRANSFER_KEY);
    if (text) {
      window.sessionStorage.removeItem(TRANSFER_KEY);
      capture(text);
    }
  }, [capture]);
}
