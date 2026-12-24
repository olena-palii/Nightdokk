export const detailTabs = ['chat', 'report', 'overview', 'plan', 'decisions', 'stream', 'changes', 'effort', 'issues'] as const;
export type DetailTab = (typeof detailTabs)[number];
