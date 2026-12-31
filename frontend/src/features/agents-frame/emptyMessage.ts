import type { AgentTab } from '@/domain/route';

export function emptyMessage(tab: AgentTab, term: string): string {
  if (tab === 'requests') return term ? 'No matching requests.' : 'No runs are waiting for your input.';
  if (tab === 'ready') return term ? 'No matching pull requests.' : 'No pull requests are awaiting your review.';
  if (tab === 'done') return term ? 'No matching finished runs.' : 'No runs have finished yet.';
  return term ? 'No matching runs. Try another ID, branch or title.' : 'No agents are working right now.';
}
