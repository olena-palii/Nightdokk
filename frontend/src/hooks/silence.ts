import { api, NoAnswerError } from '@/api/client';

const ANSWER_MS = 2_000;

type Listener = (isSilent: boolean) => void;

const listeners = new Set<Listener>();
let answersSeen = 0;

export function onConnection(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function announceSilence() {
  for (const listener of listeners) listener(true);
}

export function announceAnswer() {
  answersSeen += 1;
  for (const listener of listeners) listener(false);
}

export function nightdokkAnswers(): Promise<boolean> {
  const seenBefore = answersSeen;
  return new Promise((resolve) => {
    const request = new AbortController();
    const tell = (isAnswer: boolean) => {
      clearTimeout(timer);
      if (isAnswer) announceAnswer();
      resolve(isAnswer || answersSeen > seenBefore);
    };
    const timer = setTimeout(() => {
      request.abort();
      tell(false);
    }, ANSWER_MS);
    api.health(request.signal).then(
      () => tell(true),
      (error: unknown) => tell(!(error instanceof NoAnswerError) && !request.signal.aborted),
    );
  });
}
