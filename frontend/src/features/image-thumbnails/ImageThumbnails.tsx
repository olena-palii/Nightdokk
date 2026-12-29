import { useState } from 'react';
import type { InboxImage } from '@/domain/types';
import { cx, Dialog, focusRing, Panel } from '@/ui';

export function ImageThumbnails({ images }: { images: readonly InboxImage[] }) {
  const [open, setOpen] = useState<InboxImage | null>(null);
  if (images.length === 0) return null;
  return (
    <>
      <ul className="flex flex-wrap gap-2">
        {images.map((image) => (
          <li key={image.id}>
            <Panel
              as="button"
              type="button"
              aria-label={`Open ${image.name}`}
              onClick={() => setOpen(image)}
              className={cx('block h-16 w-24 cursor-zoom-in overflow-hidden bg-surface-subtle', focusRing)}>
              {image.url ? (
                <img src={image.url} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="text-style-caption">{image.name}</span>
              )}
            </Panel>
          </li>
        ))}
      </ul>
      <Dialog open={open !== null} title={open?.name ?? ''} onClose={() => setOpen(null)} className="max-w-4xl!">
        {open?.url ? <img src={open.url} alt={open.name} className="max-h-[75vh] w-full object-contain" /> : null}
      </Dialog>
    </>
  );
}
