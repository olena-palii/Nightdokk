import type { CheckWait } from '@/domain/checkWaits';
import type { HistoryEntry } from '@/domain/history';
import type { MergedPullRequest } from '@/domain/pullRequestInsights';
import type { ReviewComments } from '@/domain/reviewComments';
import type { PullRequestReview } from '@/domain/reviewCost';
import type { AgentTelemetry, SkillInvocations } from '@/domain/types';
import { createSlice } from './createSlice';

export interface InsightsStore {
  history: readonly HistoryEntry[];
  checkWaits: readonly CheckWait[];
  mergedPullRequests: readonly MergedPullRequest[];
  pullRequestReviews: readonly PullRequestReview[];
  reviewComments: readonly ReviewComments[];
  skillInvocations: SkillInvocations;
  agentTelemetry: AgentTelemetry;
}

export const [useInsightsStore, provideInsights] = createSlice<InsightsStore>('insights');
