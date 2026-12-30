import type { BoardColumn, BoardTask, Story } from '@/domain/types';
import { buildProgressSegments } from '@/features/board-columns/columns';
import { useBoardsStore } from '@/store/boards';
import { SegmentedMeter } from '@/ui';

export function StoryProgress({ story, columnOf }: { story: Story; columnOf: (task: BoardTask) => BoardColumn }) {
  const { tasks } = useBoardsStore();
  const inside = tasks.filter(({ parentId }) => parentId === story.id);
  const done = inside.filter((task) => columnOf(task) === 'done').length;
  if (inside.length === 0) return <span className="text-style-caption">No tasks yet</span>;
  return (
    <span className="flex items-center gap-2.5">
      <span className="w-24">
        <SegmentedMeter
          segments={buildProgressSegments(inside, columnOf)}
          total={inside.length}
          valueNow={Math.round((done / inside.length) * 100)}
          label={`${story.title} progress`}
        />
      </span>
      <span className="text-style-caption tabular-nums">
        {done}/{inside.length} done
      </span>
    </span>
  );
}
