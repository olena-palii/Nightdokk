import { useState } from 'react';
import { formatAgo, formatMoment } from '@/domain/format';
import { inboxTitle } from '@/domain/inbox';
import type { InboxImage, InboxItem } from '@/domain/types';
import { InboxConvertActions } from '@/features/inbox-convert/InboxConvertActions';

import { Button, Dialog, Panel, Select, cx, focusRing, CrewPortrait, ownerOf } from '@/ui';
import { useProjectsStore } from '@/store/projects';
import { projectColor } from '@/styles/theme';
import { useInboxStore } from '@/store/inbox';

const NO_PROJECT = 'none';

function ProjectPicker({ item }: { item: InboxItem }) {
  const { projects } = useProjectsStore();
  const { setInboxProject } = useInboxStore();
  const options = [{ value: NO_PROJECT, label: 'No project' }, ...projects.map((project) => ({ value: project.id, label: project.name }))];
  return (
    <Select
      aria-label={`Project of "${inboxTitle(item)}"`}
      value={item.projectId ?? NO_PROJECT}
      options={options}
      onChange={(value) => setInboxProject(item.id, value === NO_PROJECT ? null : value)}
      className="h-7 py-0 text-style-caption"
    />
  );
}

function Thumbnails({ images }: { images: readonly InboxImage[] }) {
  const [open, setOpen] = useState<InboxImage | null>(null);
  if (images.length === 0) return null;
  return (
    <>
      <ul className="flex flex-wrap gap-2">
        {images.map((image) => (
          <li key={image.id}>
            <button
              type="button"
              aria-label={`Open ${image.name}`}
              onClick={() => setOpen(image)}
              className={cx(
                'block h-16 w-24 cursor-zoom-in overflow-hidden border rounded-panel border-border bg-surface-subtle',
                focusRing,
              )}>
              {image.url ? (
                <img src={image.url} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="text-style-caption">{image.name}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <Dialog open={open !== null} title={open?.name ?? ''} onClose={() => setOpen(null)} className="max-w-4xl">
        {open?.url ? <img src={open.url} alt={open.name} className="max-h-[75vh] w-full object-contain" /> : null}
      </Dialog>
    </>
  );
}

function PostAddress({ item }: { item: InboxItem }) {
  const { projects } = useProjectsStore();
  const project = projects.find(({ id }) => id === item.projectId);
  const [captured] = useState(() => new Date(Date.now() - item.createdMinAgo * 60_000));
  return (
    <div className="post-address">
      <CrewPortrait member={ownerOf('inbox')} />
      <strong style={project && { color: `color-mix(in oklab, ${projectColor(project.paletteId)} 62%, var(--color-heading))` }}>
        To {project?.name ?? 'myself'}
      </strong>
      <time dateTime={captured.toISOString()}>{formatMoment(captured)}</time>
    </div>
  );
}

export function InboxCard({ item, onDismiss }: { item: InboxItem; onDismiss: (id: string) => void }) {
  return (
    <Panel padding="sm" className="postcard">
      <PostAddress item={item} />
      <div className="min-w-0 space-y-2">
        {item.text ? (
          <p className="text-style-heading break-words">{item.text}</p>
        ) : (
          <p className="text-style-label text-text-secondary break-words">{inboxTitle(item)}</p>
        )}
        <Thumbnails images={item.images ?? []} />
        <div className="flex flex-wrap items-center gap-2 text-style-caption">
          <ProjectPicker item={item} />
          <span>{formatAgo(item.createdMinAgo)}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <InboxConvertActions item={item} />
        <Button variant="ghost" size="sm" onClick={() => onDismiss(item.id)}>
          Dismiss
        </Button>
      </div>
    </Panel>
  );
}
