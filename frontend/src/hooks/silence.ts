import { api, NoAnswerError } from '@/api/client';

const ANSWER_MS = 2_000;

const listeners = new Set<() => void>();

export function onSilence(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function answers(): Promise<boolean> {
  return new Promise((resolve) => {
    const request = new AbortController();
    const timer = setTimeout(() => {
      request.abort();
      resolve(false);
    }, ANSWER_MS);
    const tell = (isAnswer: boolean) => {
      clearTimeout(timer);
      resolve(isAnswer);
    };
    api.health(request.signal).then(
      () => tell(true),
      (error: unknown) => tell(!(error instanceof NoAnswerError)),
    );
  });
}

export async function explainNoAnswer(problem: unknown): Promise<unknown> {
  if (!(problem instanceof NoAnswerError)) return problem;
  if (await answers()) return new Error('The answer took too long or was cut off');
  for (const listener of listeners) listener();
  return problem;
}
