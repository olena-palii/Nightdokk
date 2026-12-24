export const effortLevels = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type EffortLevel = (typeof effortLevels)[number];

export const claudeEfforts = ['low', 'medium', 'high', 'xhigh', 'max'] as const satisfies readonly EffortLevel[];
export const standardEfforts = ['low', 'medium', 'high', 'xhigh'] as const satisfies readonly EffortLevel[];

const effortLabels: Record<EffortLevel, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
};

export const effortLabel = (level: EffortLevel): string => effortLabels[level];
