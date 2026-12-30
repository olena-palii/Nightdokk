import { Plus, Upload } from 'lucide-react';
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Button } from './Button';
import { cx, focusRing } from './cx';

export interface FileDropZoneProps {
  inputLabel: string;
  onFiles: (files: readonly File[]) => void;
  compact?: boolean;
  children?: ReactNode;
}

const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

export function FileDropZone({ inputLabel, onFiles, compact = false, children }: FileDropZoneProps) {
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const pick = () => picker.current?.click();
  return (
    <div
      className={cx('space-y-2', compact && over && 'rounded-control outline-2 outline-offset-4 outline-dashed outline-highlight-border')}
      onDragOver={(event) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        onFiles(Array.from(event.dataTransfer.files));
      }}>
      {children}
      {compact ? (
        <Button size="sm" variant="ghost" onClick={pick}>
          <Plus size={14} aria-hidden />
          {over ? 'Drop to attach' : 'Add files'}
        </Button>
      ) : (
        <button
          type="button"
          onClick={pick}
          className={cx(
            'flex w-full cursor-pointer flex-col items-center gap-1.5 rounded-control border border-dashed px-4 py-5 text-style-label transition-colors',
            over
              ? 'border-highlight-border bg-accent-soft text-heading'
              : 'border-border-strong text-text-secondary hover:border-highlight-border hover:bg-hover',
            focusRing,
          )}>
          <Upload size={20} aria-hidden />
          <span>{over ? 'Drop to attach' : 'Drop files here or click to attach'}</span>
        </button>
      )}
      <input
        hidden
        type="file"
        multiple
        ref={picker}
        aria-label={inputLabel}
        onChange={(event) => {
          onFiles(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
    </div>
  );
}
