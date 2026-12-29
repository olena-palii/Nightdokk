import { useState } from 'react';
import { formatAgo, formatMoment } from '@/domain/format';
import { inboxTitle } from '@/domain/inbox';
import type { InboxItem } from '@/domain/types';
import { ImageThumbnails } from '@/features/image-thumbnails/ImageThumbnails';
import { InboxConvertActions } from '@/features/inbox-convert/InboxConvertActions';

import { Button, Panel, Select, CrewPortrait, ownerOf } from '@/ui';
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
        <ImageThumbnails images={item.images ?? []} />
        <div className="flex flex-wrap items-center gap-2 text-style-caption">
          <ProjectPicker item={item} />
          <span>{formatAgo(item.createdMinAgo)}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-3">
        <InboxConvertActions item={item} />
        <Button variant="ghost" size="sm" onClick={() => onDismiss(item.id)}>
          Dismiss
        </Button>
      </div>
    </Panel>
  );
}
