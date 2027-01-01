import { isReadyForYou, listedStatus } from '@/domain/listedRuns';
import type { RunPullRequest } from '@/domain/orchestratorRuns';
import type { RunDetail } from '@/domain/runDetails';
import type { Decision } from '@/features/quick-decision/RunDecision';
import type { RefusalWatch } from '@/features/sending/useRefusal';
import { useSending } from '@/features/sending/useSending';
import { useOrchestratorRunsStore } from '@/store/orchestratorRuns';
import { useRunDetailsStore } from '@/store/runDetails';
import { RequestAnswers, type ChecksChoice } from './RequestAnswers';

const askedText = (run: RunDetail, { number }: RunPullRequest) =>
  isReadyForYou(run) ? `Pull request #${String(number)} waits for your review. Merge it on GitHub` : listedStatus(run).text;

const asksYou = (run: RunDetail) => run.state === 'waiting_input' && !run.question;

export function useRequestDecision(run: RunDetail, { refusal, watch }: RefusalWatch): Decision | null {
  const { answerChecks } = useRunDetailsStore();
  const { readAgain } = useOrchestratorRunsStore();
  const request = run.pull_request;
  const commit = request?.commit ?? '';
  const { sending, send } = useSending(commit);
  if (!request || !asksYou(run)) return null;
  const choose = async (choice: ChecksChoice) => {
    await send(() => watch(commit, 'The answer was not sent', () => answerChecks(run.id, commit, choice)));
    readAgain();
  };
  const text = askedText(run, request);
  return {
    pinned: true,
    content: null,
    expandLabel: null,
    actionable: true,
    text: refusal ? `${text}. ${refusal.text}` : text,
    quick: <RequestAnswers run={run} request={request} sending={sending} onChoose={(choice) => void choose(choice)} />,
  };
}
