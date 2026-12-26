import type { ChangeSizeGroup } from '@/domain/reviewCost';

export const SIZES: Record<ChangeSizeGroup, { name: string; lines: string }> = {
  small: { name: 'Small', lines: 'Under 100 lines' },
  medium: { name: 'Medium', lines: '100 to 1000 lines' },
  large: { name: 'Large', lines: 'Over 1000 lines' },
};
