import { api, NoAnswerError } from '@/api/client';

const ANSWER_MS = 2_000;

const listeners = new Set<() => void>();
let answersSeen = 0;

export function onSilence(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function announceSilence() {
  for (const listener of listeners) listener();
}

export function noteAnswer() {
  answersSeen += 1;
}

function answers(): Promise<boolean> {
  const seenBefore = answersSeen;
  return new Promise((resolve) => {
    const request = new AbortController();
    const timer = setTimeout(() => {
      request.abort();
      resolve(answersSeen > seenBefore);
    }, ANSWER_MS);
    const tell = (isAnswer: boolean) => {
      clearTimeout(timer);
      resolve(isAnswer || answersSeen > seenBefore);
    };
    api.health(request.signal).then(
      () => tell(true),
      (error: unknown) => tell(!(error instanceof NoAnswerError)),
    );
  });
}

export async function explainNoAnswer(problem: unknown): Promise<unknown> {
  if (!(problem instanceof NoAnswerError)) return problem;
  return (await answers()) ? new Error('The answer took too long or was cut off') : problem;
}
