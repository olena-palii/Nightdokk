import type { OpenQuestion } from '@/domain/orchestratorRuns';
import { AnswerChat, type AnswerChatProps } from '@/features/answer-chat/AnswerChat';
import { useFollowLatest } from '@/ui';

export function RunQuestion(chat: Pick<AnswerChatProps, 'title' | 'onAnswer'> & { question: OpenQuestion }) {
  const follow = useFollowLatest(chat.question.id);
  return <AnswerChat {...chat} author="Run agent" follow={follow} />;
}
