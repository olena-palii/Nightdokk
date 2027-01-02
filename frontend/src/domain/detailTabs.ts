export const detailTabs = ['chat', 'report', 'overview', 'plan', 'stream', 'changes', 'effort', 'issues'] as const;
export type DetailTab = (typeof detailTabs)[number];
