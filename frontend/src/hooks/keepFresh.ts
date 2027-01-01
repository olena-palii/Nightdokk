import { announceSilence } from '@/api/answers';
import { NoAnswerError } from '@/api/client';
import { nightdokkAnswers } from './silence';

const ANSWER_MS = 8_000;

interface Reading<T> {
  read: (signal: AbortSignal) => Promise<T>;
  everyMs: number | null;
  answerMs?: number;
  readsAgainWithAll?: boolean;
  isFinal?: ((data: T) => boolean) | undefined;
  onData: (data: T) => void;
  onProblem: (problem: unknown) => void;
}

export interface FreshData {
  readAgain: () => void;
  nextAnswer: () => Promise<void>;
  stop: () => void;
}

const kept = new Set<() => void>();

export function readAllAgain() {
  for (const recover of kept) recover();
}

function explained(onProblem: (problem: unknown) => void) {
  let round = 0;
  let ownProblem: Error | null = null;

  const settle = () => {
    round += 1;
    ownProblem = null;
  };

  const explain = async (problem: NoAnswerError) => {
    round += 1;
    const asked = round;
    const answers = await nightdokkAnswers();
    if (asked !== round) return;
    ownProblem = answers ? new Error('The answer took too long or was cut off') : null;
    if (!answers) announceSilence();
    onProblem(ownProblem ?? problem);
  };

  const showProblem = (problem: unknown) => {
    if (problem instanceof NoAnswerError) {
      onProblem(ownProblem ?? problem);
      void explain(problem);
    } else {
      settle();
      onProblem(problem);
    }
  };

  return { showProblem, settle };
}

export function keepFresh<T>({
  read,
  everyMs,
  answerMs = ANSWER_MS,
  readsAgainWithAll = true,
  isFinal = () => false,
  onData,
  onProblem,
}: Reading<T>): FreshData {
  let current: AbortController | null = null;
  let answerTimer: ReturnType<typeof setTimeout> | undefined;
  let nextTimer: ReturnType<typeof setTimeout> | undefined;
  let overdue = false;
  let isRecovering = false;
  let recoveryWaits = false;
  let stopped = false;
  let waiting: (() => void)[] = [];
  const { showProblem, settle } = explained(onProblem);

  const tellWaiting = () => {
    for (const tell of waiting) tell();
    waiting = [];
  };

  const drop = () => {
    settle();
    clearTimeout(answerTimer);
    clearTimeout(nextTimer);
    current?.abort();
    current = null;
    overdue = false;
    recoveryWaits = false;
  };

  const ask = (recovering = false) => {
    isRecovering = recovering;
    clearTimeout(nextTimer);
    const request = new AbortController();
    current = request;
    overdue = false;
    recoveryWaits = false;
    const finish = (show: () => void) => {
      if (current !== request) return;
      clearTimeout(answerTimer);
      current = null;
      show();
      tellWaiting();
      if (overdue || recoveryWaits) ask(recoveryWaits);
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
      finish(() => showProblem(problem));
    }, answerMs);
    read(request.signal).then(
      (data) =>
        finish(() => {
          settle();
          if (isFinal(data)) {
            clearTimeout(nextTimer);
            overdue = false;
          }
          onData(data);
        }),
      (problem: unknown) => finish(() => showProblem(problem)),
    );
  };

  const recover = () => {
    if (current !== null && isRecovering) {
      recoveryWaits = true;
      return;
    }
    drop();
    ask(true);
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
      kept.delete(recover);
      drop();
      tellWaiting();
    },
  };
  if (readsAgainWithAll) kept.add(recover);
  ask();
  return fresh;
}
