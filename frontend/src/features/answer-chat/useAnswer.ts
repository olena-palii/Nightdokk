import { useId, useRef } from 'react';
import type { OpenQuestion } from '@/domain/orchestratorRuns';
import { useSending } from '@/features/sending/useSending';
import { useUnsentText } from '@/features/unsent-text/useUnsentText';
import { questionPlace } from './questionPlace';

export function useAnswer(question: OpenQuestion | null, onAnswer: (question: OpenQuestion, text: string) => Promise<void>) {
  const place = question ? questionPlace(question) : '';
  const { text: answer, write, forget } = useUnsentText(`answer/${place}`);
  const { sending, problem, send } = useSending(place);
  const input = useRef<HTMLTextAreaElement>(null);
  const promptId = useId();
  const ready = answer.trim() !== '' && !sending;
  const submit = async () => {
    if (question && ready && (await send(() => onAnswer(question, answer)))) forget(answer);
  };
  return { answer, write, submit: () => void submit(), ready, problem, input, promptId };
}

export type Answer = ReturnType<typeof useAnswer>;
