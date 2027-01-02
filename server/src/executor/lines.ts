interface LineOptions {
  onLine: (line: string) => void;
  signal: AbortSignal;
}

export async function* linesOf(send: (options: LineOptions) => Promise<unknown>, signal?: AbortSignal): AsyncGenerator<string> {
  if (signal?.aborted === true) return;
  const left = new AbortController();
  let waiting: string[] = [];
  let news = Promise.withResolvers<undefined>();
  const state = { isEnded: false };
  const answer = send({
    onLine: (line) => {
      waiting.push(line);
      news.resolve(undefined);
    },
    signal: signal === undefined ? left.signal : AbortSignal.any([signal, left.signal]),
  }).finally(() => {
    state.isEnded = true;
    news.resolve(undefined);
  });
  const ended = answer.catch(() => undefined);
  try {
    while (!state.isEnded || waiting.length > 0) {
      await news.promise;
      news = Promise.withResolvers<undefined>();
      const lines = waiting;
      waiting = [];
      yield* lines;
    }
    await answer;
  } finally {
    left.abort();
    await ended;
  }
}
