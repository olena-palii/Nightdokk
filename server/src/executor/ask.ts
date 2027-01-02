import { RemoteError } from '../core/pullRequests.ts';
import type { Connection } from './connection.ts';

export type Ask = Connection['call'];

export const unlessStopped =
  (ask: Ask): Ask =>
  async (method, params, options) => {
    const signal = options?.signal;
    if (signal?.aborted) throw new RemoteError('unreachable', 'Nightdokk is stopping', { cause: signal.reason });
    return await ask(method, params, options);
  };
