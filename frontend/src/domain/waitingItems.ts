import { READY_LABEL, type ListedRun, type OpenQuestion } from './orchestratorRuns';
import { formatRoute } from './route';
import { sessionAddress } from './sessionAddress';

export interface AskingSession {
  id: string;
  title: string;
  question: OpenQuestion;
}

export interface WaitingItem {
  key: string;
  title: string;
  text: string;
  address: string;
}

const questionKey = ({ session_id, id }: OpenQuestion) => `question/${session_id}/${String(id)}`;

function waitingRun({ id, title, question, approval }: ListedRun): WaitingItem[] {
  const address = formatRoute({ page: 'run', runId: id, tab: question ? 'chat' : null });
  if (question) return [{ key: questionKey(question), title, text: question.prompt, address }];
  return approval ? [{ key: `approval/${id}/${approval.session_id}`, title, text: READY_LABEL, address }] : [];
}

export function waitingItems(runs: readonly ListedRun[], sessions: readonly AskingSession[]): WaitingItem[] {
  return [
    ...runs.flatMap(waitingRun),
    ...sessions.map(({ id, title, question }) => ({
      key: questionKey(question),
      title,
      text: question.prompt,
      address: sessionAddress(id, 'chat'),
    })),
  ];
}

export const tabTitle = (waiting: number) => (waiting > 0 ? `(${String(waiting)}) Nightdokk` : 'Nightdokk');
