import type { HistoryEntry } from '@/domain/history';
import type { MergedPullRequest } from '@/domain/pullRequestInsights';
import type { PullRequestReview } from '@/domain/reviewCost';
import type { AgentTelemetry, SkillInvocations } from '@/domain/types';
import { createSlice } from './createSlice';

export interface InsightsStore {
  history: readonly HistoryEntry[];
  mergedPullRequests: readonly MergedPullRequest[];
  pullRequestReviews: readonly PullRequestReview[];
  skillInvocations: SkillInvocations;
  agentTelemetry: AgentTelemetry;
}

export const [useInsightsStore, provideInsights] = createSlice<InsightsStore>('insights');
