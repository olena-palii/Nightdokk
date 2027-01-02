import type { ReactNode } from 'react';
import { isReadyForYou, listedStatus } from '@/domain/listedRuns';
import type { RequestAnswer, RunPullRequest } from '@/domain/orchestratorRuns';
import { readyText } from '@/domain/runPullRequests';
import type { RunDetail } from '@/domain/runDetails';
import type { Decision } from '@/features/quick-decision/RunDecision';
import type { RefusalWatch } from '@/features/sending/useRefusal';
import { useSending } from '@/features/sending/useSending';
import { useOrchestratorRunsStore } from '@/store/orchestratorRuns';
import { useRunDetailsStore } from '@/store/runDetails';
import { RequestAnswers } from './RequestAnswers';

const askedText = (run: RunDetail, request: RunPullRequest) => (isReadyForYou(run) ? readyText(request) : listedStatus(run).text);

const asksYou = (run: RunDetail) => run.state === 'waiting_input' && !run.question;

export function useRequestDecision(run: RunDetail, { refusal, watch }: RefusalWatch, stop: ReactNode): Decision | null {
  const { answerPullRequest } = useRunDetailsStore();
  const { readAgain } = useOrchestratorRunsStore();
  const request = run.pull_request;
  const commit = request?.commit ?? '';
  const { sending, send } = useSending(commit);
  if (!request || !asksYou(run)) return null;
  const choose = async (choice: RequestAnswer) => {
    await send(() => watch(commit, 'The answer was not sent', () => answerPullRequest(run.id, commit, choice)));
    readAgain();
  };
  const text = askedText(run, request);
  return {
    pinned: true,
    content: null,
    expandLabel: null,
    actionable: true,
    text: refusal ? `${text}. ${refusal.text}` : text,
    quick: <RequestAnswers run={run} request={request} sending={sending} stop={stop} onChoose={(choice) => void choose(choice)} />,
  };
}
