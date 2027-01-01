import { useId, useRef } from 'react';
import type { OpenQuestion } from '@/domain/orchestratorRuns';
import { useSending } from '@/features/sending/useSending';
import { useChatDraft } from '@/store/chatDrafts';
import { questionPlace } from './questionPlace';

export function useAnswer(question: OpenQuestion | null, onAnswer: (question: OpenQuestion, text: string) => Promise<void>) {
  const place = question ? questionPlace(question) : '';
  const { answer, update } = useChatDraft(place);
  const { sending, problem, send } = useSending(place);
  const input = useRef<HTMLTextAreaElement>(null);
  const promptId = useId();
  const ready = answer.trim() !== '' && !sending;
  const write = (text: string) => update({ answer: text });
  const submit = async () => {
    if (question && ready && (await send(() => onAnswer(question, answer)))) write('');
  };
  return { answer, write, submit: () => void submit(), ready, problem, input, promptId };
}

export type Answer = ReturnType<typeof useAnswer>;
