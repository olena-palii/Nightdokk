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
