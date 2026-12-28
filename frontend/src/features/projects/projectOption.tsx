import type { PrototypeProject } from '@/domain/types';
import { projectColor } from '@/styles/theme';
import { ColorDot, type SelectOption } from '@/ui';

export function projectOption({ id, name, paletteId }: PrototypeProject): SelectOption<string> {
  return { value: id, label: name, icon: <ColorDot color={projectColor(paletteId)} /> };
}
