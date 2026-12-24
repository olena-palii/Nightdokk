import { LayoutGrid } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { PrototypeProject } from '@/domain/types';
import { Chip, ColorDot, Select, cx } from '@/ui';
import { projectColor } from '@/styles/theme';

const ALL = 'all-projects';

export interface ProjectFilterBarProps {
  projects: PrototypeProject[];
  selectedIds: string[];
  onSelectProject: (id: string) => void;
  onSelectAll: () => void;
  ariaLabel?: string;
}

function useChipsOverflow() {
  const box = useRef<HTMLDivElement>(null);
  const chips = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  useLayoutEffect(() => {
    const [outer, row] = [box.current, chips.current];
    if (!outer || !row) return undefined;
    const measure = () => setOverflowing(row.getBoundingClientRect().width > outer.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    observer.observe(row);
    return () => observer.disconnect();
  }, []);
  return { box, chips, overflowing };
}

export function ProjectFilterBar({
  projects,
  selectedIds,
  onSelectProject,
  onSelectAll,
  ariaLabel = 'Project filter',
}: ProjectFilterBarProps) {
  const allSelected = selectedIds.length === projects.length;
  const only = selectedIds.length === 1 ? selectedIds[0] : undefined;
  const { box, chips, overflowing } = useChipsOverflow();

  return (
    <div ref={box} className="project-filter relative flex min-w-0 flex-1 items-center" role="group" aria-label={ariaLabel}>
      <div className={cx(overflowing ? 'invisible absolute inset-x-0 top-0 h-0 overflow-hidden' : 'contents')}>
        <div ref={chips} className="flex w-max shrink-0 gap-1.5">
          <Chip leading={<LayoutGrid size={13} aria-hidden />} selected={allSelected} onClick={onSelectAll} aria-label="All projects">
            All
          </Chip>
          {projects.map((project) => (
            <Chip
              key={project.id}
              selected={!allSelected && selectedIds.includes(project.id)}
              leading={<ColorDot color={projectColor(project.paletteId)} />}
              onClick={() => onSelectProject(project.id)}>
              {project.name}
            </Chip>
          ))}
        </div>
      </div>
      {overflowing ? (
        <Select
          aria-label="Project"
          className="w-44 max-w-full min-w-0"
          value={allSelected || !only ? ALL : only}
          options={[
            { value: ALL, label: 'All projects', icon: <LayoutGrid size={13} aria-hidden /> },
            ...projects.map((project) => ({
              value: project.id,
              label: project.name,
              icon: <ColorDot color={projectColor(project.paletteId)} />,
            })),
          ]}
          onChange={(id) => (id === ALL ? onSelectAll() : onSelectProject(id))}
        />
      ) : null}
    </div>
  );
}
