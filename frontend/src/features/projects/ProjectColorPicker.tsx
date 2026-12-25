import type { PrototypeProject } from '@/domain/types';
import { PROJECT_COLORS } from '@/styles/theme';
import { useProjectsStore } from '@/store/projects';
import { PalettePicker, useSaveNotice } from '@/ui';

export function ProjectColorPicker({ project }: { project: PrototypeProject }) {
  const { setProjectPalette } = useProjectsStore();
  const notifySaved = useSaveNotice();
  return (
    <PalettePicker
      value={project.paletteId}
      onChange={(nextPalette) => {
        const previous = project.paletteId;
        setProjectPalette(project.id, nextPalette);
        notifySaved({
          key: `colors.${project.id}`,
          message: `${project.name} color saved: ${nextPalette ? PROJECT_COLORS[nextPalette].label : 'Automatic'}`,
          undo: () => setProjectPalette(project.id, previous),
        });
      }}
      label={`${project.name} color`}
    />
  );
}
