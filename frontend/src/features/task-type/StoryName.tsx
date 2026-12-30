import { formatRoute } from '@/domain/route';
import type { Story } from '@/domain/types';
import { cx, focusRing } from '@/ui';
import { TypeIcon } from './TypeIcon';

export function StoryName({ title }: { title: string | undefined }) {
  if (!title) return null;
  return (
    <span title={title} className="flex items-start gap-1.5 text-style-caption text-text-faint">
      <TypeIcon type="story" />
      <span className="line-clamp-2 min-w-0 wrap-anywhere">{title}</span>
    </span>
  );
}

export function StoryLink({ story }: { story: Story }) {
  return (
    <a
      href={formatRoute({ page: 'task', taskId: story.id })}
      title={`${story.key} ${story.title}`}
      className={cx('flex min-w-0 items-start gap-1.5 text-style-body text-text! hover:underline', focusRing)}>
      <TypeIcon type="story" />
      <span className="line-clamp-2 min-w-0 wrap-anywhere">{story.title}</span>
    </a>
  );
}
