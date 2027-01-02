import type { AwakeClockPort } from '../core/providers.ts';
import type { Connection } from './connection.ts';

const LOOK_MS = 1000;
const PING_EVERY_SECONDS = 10;
const LONGEST_SILENCE_SECONDS = 60;

export function afterAwake(clock: AwakeClockPort, seconds: number, act: () => void): () => void {
  const from = clock.awakeSeconds();
  const timer = setInterval(() => {
    if (clock.awakeSeconds() - from < seconds) return;
    clearInterval(timer);
    act();
  }, LOOK_MS);
  return () => clearInterval(timer);
}

export function endWhenSilent(connection: Connection, clock: AwakeClockPort): () => void {
  let forget: () => void;
  const giveUp = (): void => connection.end(new Error(`The executor did not answer for ${String(LONGEST_SILENCE_SECONDS)} seconds`));
  const pingLater = (): void => {
    forget = afterAwake(clock, PING_EVERY_SECONDS, ping);
  };
  const ping = (): void => {
    forget = afterAwake(clock, LONGEST_SILENCE_SECONDS, giveUp);
    const answered = (): void => {
      forget();
      if (connection.isOpen) pingLater();
    };
    connection.call('executor.echo', { lines: [], repeat: 1 }).then(answered, answered);
  };
  pingLater();
  return () => forget();
}
