import { CHECK_WAITS } from '@/mocks/checkWaitData';
import { PROJECT_HISTORY } from '@/mocks/historyData';
import { MERGED_PULL_REQUESTS } from '@/mocks/pullRequestData';
import { REVIEW_COMMENTS } from '@/mocks/reviewCommentData';
import { PULL_REQUEST_REVIEWS } from '@/mocks/reviewCostData';
import { AGENT_TELEMETRY, SKILL_INVOCATIONS } from '@/mocks/usageData';
import type { InsightsStore } from '@/store/insights';

export const MOCK_INSIGHTS: InsightsStore = {
  history: PROJECT_HISTORY,
  checkWaits: CHECK_WAITS,
  mergedPullRequests: MERGED_PULL_REQUESTS,
  pullRequestReviews: PULL_REQUEST_REVIEWS,
  reviewComments: REVIEW_COMMENTS,
  skillInvocations: SKILL_INVOCATIONS,
  agentTelemetry: AGENT_TELEMETRY,
};
