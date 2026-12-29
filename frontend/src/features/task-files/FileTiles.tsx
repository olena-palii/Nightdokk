import { Download, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button, Dialog, Panel, cx, focusRing } from '@/ui';
import { KIND_ICONS, extensionOf, fileKind, fileSize, isPlainText } from './fileKinds';

export interface TileFile {
  id: string;
  name: string;
  source: File | string;
  onRemove?: () => void;
}

const TEXT_SHOWN = 100_000;

const kindOf = ({ source }: TileFile) => (typeof source === 'string' ? 'image' : fileKind(source));

function useSource(source: File | string, attribute: 'src' | 'href') {
  return useCallback(
    (element: HTMLElement | null) => {
      if (!element) return undefined;
      const url = typeof source === 'string' ? source : URL.createObjectURL(source);
      element.setAttribute(attribute, url);
      return () => {
        if (typeof source !== 'string') URL.revokeObjectURL(url);
      };
    },
    [attribute, source],
  );
}

function Picture({ file, alt, className }: { file: TileFile; alt: string; className: string }) {
  return <img ref={useSource(file.source, 'src')} alt={alt} className={className} />;
}

function DownloadLink({ file, labelled = false }: { file: TileFile; labelled?: boolean }) {
  return (
    <a
      ref={useSource(file.source, 'href')}
      download={file.name}
      aria-label={`Download ${file.name}`}
      title="Download"
      className={cx(
        'touch-target relative inline-flex min-h-7 min-w-7 items-center justify-center gap-1.5 rounded-control text-style-label hover:bg-hover hover:text-heading',
        labelled && 'px-2',
        focusRing,
      )}>
      <Download size={14} aria-hidden />
      {labelled ? 'Download' : null}
    </a>
  );
}

function TextPreview({ file }: { file: File }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let shown = true;
    const show = (value: string) => {
      if (shown) setText(value);
    };
    file
      .slice(0, TEXT_SHOWN)
      .text()
      .then(show, () => show('This file could not be read.'));
    return () => {
      shown = false;
    };
  }, [file]);
  return (
    <>
      <pre className="text-style-code whitespace-pre-wrap wrap-anywhere">{text ?? 'Opening…'}</pre>
      {file.size > TEXT_SHOWN ? (
        <p className="mt-3 text-style-caption">Only the start is shown. Download the file to see the rest.</p>
      ) : null}
    </>
  );
}

function Preview({ file }: { file: TileFile }) {
  if (kindOf(file) === 'image') return <Picture file={file} alt={file.name} className="max-h-[75vh] w-full object-contain" />;
  if (typeof file.source !== 'string' && isPlainText(file.source)) return <TextPreview file={file.source} />;
  return <p className="text-style-body">This kind of file has no preview. Download it to open it.</p>;
}

function Tile({ file, onOpen }: { file: TileFile; onOpen: () => void }) {
  const kind = kindOf(file);
  const Icon = KIND_ICONS[kind];
  const extension = extensionOf(file.name).toUpperCase();
  return (
    <Panel as="li" className="flex min-w-0 flex-col overflow-hidden">
      <button
        type="button"
        aria-label={`Open ${file.name}`}
        onClick={onOpen}
        className={cx(
          'grid h-24 w-full cursor-zoom-in place-items-center overflow-hidden border-b border-divider bg-surface-subtle hover:bg-hover',
          focusRing,
        )}>
        {kind === 'image' ? (
          <Picture file={file} alt="" className="h-24 w-full object-cover" />
        ) : (
          <Icon size={32} strokeWidth={1.5} aria-hidden className="text-text-secondary" />
        )}
      </button>
      <div className="px-2 pt-1.5 pb-1">
        <p title={file.name} className="truncate text-style-label text-heading">
          {file.name}
        </p>
        <div className="flex min-h-7 items-center">
          <span className="min-w-0 flex-1 truncate text-style-caption">
            {[extension, typeof file.source === 'string' ? '' : fileSize(file.source.size)].filter(Boolean).join(' · ')}
          </span>
          <DownloadLink file={file} />
          {file.onRemove ? (
            <Button size="sm" variant="ghost" title="Delete" aria-label={`Delete ${file.name}`} onClick={file.onRemove} className="px-1.5!">
              <Trash2 size={14} aria-hidden />
            </Button>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}

export function FileTiles({ files }: { files: readonly TileFile[] }) {
  const [open, setOpen] = useState<TileFile | null>(null);
  return (
    <>
      <ul aria-label="Attached files" className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3">
        {files.map((file) => (
          <Tile key={file.id} file={file} onOpen={() => setOpen(file)} />
        ))}
      </ul>
      <Dialog
        open={open !== null}
        title={open?.name ?? ''}
        onClose={() => setOpen(null)}
        className="max-w-4xl!"
        footer={open ? <DownloadLink file={open} labelled /> : null}>
        {open ? <Preview file={open} /> : null}
      </Dialog>
    </>
  );
}
