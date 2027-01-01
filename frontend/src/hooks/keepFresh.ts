import { NoAnswerError } from '@/api/client';
import { announceSilence, explainNoAnswer } from './silence';

const ANSWER_MS = 8_000;

interface Reading<T> {
  read: (signal: AbortSignal) => Promise<T>;
  everyMs: number | null;
  isFinal?: ((data: T) => boolean) | undefined;
  onData: (data: T) => void;
  onProblem: (problem: unknown) => void;
  explain?: (problem: unknown) => unknown;
}

export interface FreshData {
  readAgain: () => void;
  nextAnswer: () => Promise<void>;
  stop: () => void;
}

const kept = new Set<FreshData>();

export function readAllAgain() {
  for (const fresh of kept) fresh.readAgain();
}

export function keepFresh<T>({
  read,
  everyMs,
  isFinal = () => false,
  onData,
  onProblem,
  explain = explainNoAnswer,
}: Reading<T>): FreshData {
  let current: AbortController | null = null;
  let answerTimer: ReturnType<typeof setTimeout> | undefined;
  let nextTimer: ReturnType<typeof setTimeout> | undefined;
  let overdue = false;
  let stopped = false;
  let waiting: (() => void)[] = [];

  const tellWaiting = () => {
    for (const tell of waiting) tell();
    waiting = [];
  };

  const drop = () => {
    clearTimeout(answerTimer);
    clearTimeout(nextTimer);
    current?.abort();
    current = null;
    overdue = false;
  };

  const ask = () => {
    const request = new AbortController();
    current = request;
    overdue = false;
    const finish = (show: () => void) => {
      if (current !== request) return;
      clearTimeout(answerTimer);
      current = null;
      show();
      tellWaiting();
      if (overdue) ask();
    };
    let failed = false;
    const fail = async (reason: unknown) => {
      if (failed || current !== request) return;
      failed = true;
      clearTimeout(answerTimer);
      const problem = await explain(reason);
      finish(() => {
        if (problem instanceof NoAnswerError) announceSilence();
        onProblem(problem);
      });
    };
    if (everyMs !== null) {
      nextTimer = setTimeout(() => {
        if (current === null) ask();
        else overdue = true;
      }, everyMs);
    }
    answerTimer = setTimeout(() => {
      const problem = new NoAnswerError();
      request.abort(problem);
      void fail(problem);
    }, ANSWER_MS);
    read(request.signal).then(
      (data) =>
        finish(() => {
          if (isFinal(data)) {
            clearTimeout(nextTimer);
            overdue = false;
          }
          onData(data);
        }),
      (problem: unknown) => void fail(problem),
    );
  };

  const fresh: FreshData = {
    readAgain: () => {
      if (stopped) return;
      drop();
      ask();
    },
    nextAnswer: () => (stopped ? Promise.resolve() : new Promise((resolve) => waiting.push(resolve))),
    stop: () => {
      stopped = true;
      kept.delete(fresh);
      drop();
      tellWaiting();
    },
  };
  kept.add(fresh);
  ask();
  return fresh;
}
