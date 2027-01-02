import { connect, type ConnectionOptions } from 'node:tls';
import type { ConnectionPort } from '../core/providers.ts';

const TLS_PORT = 443;
const TIMEOUT_MS = 5000;

interface Options extends Pick<ConnectionOptions, 'port' | 'ca' | 'lookup'> {
  readonly timeout?: number;
}

export class TlsConnection implements ConnectionPort {
  readonly #options: Options;

  constructor(options: Options = {}) {
    this.#options = options;
  }

  reaches(host: string): Promise<boolean> {
    const { timeout = TIMEOUT_MS, ...options } = this.#options;
    const waits = { autoSelectFamily: true, autoSelectFamilyAttemptTimeout: timeout };
    return new Promise((resolve) => {
      const socket = connect({ port: TLS_PORT, ...options, ...waits, host, servername: host });
      const answer = (reached: boolean): void => {
        clearTimeout(tooSlow);
        resolve(reached);
        socket.destroy();
      };
      const tooSlow = setTimeout(answer, 2 * timeout, false);
      socket.once('secureConnect', () => answer(true));
      socket.on('error', () => answer(false));
      socket.once('close', () => answer(false));
    });
  }
}
