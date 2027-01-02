import { canWrite, isDirectSession, takesCommands, wakesOnMessage } from './sessions';
import type { MessageSender, Run } from './types';

export type MessageFate = 'closed' | 'at_once' | 'answers' | 'before_approval' | 'waits';

const asks = ({ status, question }: Run) => status.state === 'waiting_input' && question !== null;

function finishedFate({ pr }: Run): MessageFate {
  if (pr?.state !== 'open' && pr?.state !== 'draft') return 'closed';
  return pr.review === 'awaiting_you' ? 'before_approval' : 'waits';
}

export function messageFate(run: Run): MessageFate {
  if (!takesCommands(run)) return 'closed';
  if (asks(run)) return 'answers';
  if (isDirectSession(run)) return run.status.state === 'running' || wakesOnMessage(run) ? 'at_once' : 'waits';
  const { state } = run.status;
  if (state === 'completed') return finishedFate(run);
  return canWrite(run) || state === 'failed' ? 'waits' : 'closed';
}

export const takesMessages = (run: Run) => messageFate(run) !== 'closed';

export const roleName = ({ lead }: MessageSender) => (lead ? 'Project lead' : 'Manager');
