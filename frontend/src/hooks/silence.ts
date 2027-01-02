import { answersSeen } from '@/api/answers';
import { api, NoAnswerError } from '@/api/client';

const ANSWER_MS = 2_000;

export function nightdokkAnswers(): Promise<boolean> {
  const seenBefore = answersSeen();
  return new Promise((resolve) => {
    const request = new AbortController();
    const tell = (isAnswer: boolean) => {
      clearTimeout(timer);
      resolve(isAnswer || answersSeen() > seenBefore);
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
