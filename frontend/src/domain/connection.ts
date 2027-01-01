const LONG_SILENCE_MS = 2 * 60_000;

const AT_COMPUTER =
  'At the computer: Look at the terminal of Nightdokk. If it does not run there, run npm start. If it runs, check the network of this device.';

const TITLES = {
  restarting: 'Nightdokk is restarting.',
  unknown: 'Nightdokk is restarting or stopped.',
  long: 'Nightdokk has not answered for more than 2 minutes.',
};

const CONTINUES = 'You do not have to refresh. This page shows the last state and continues by itself.';

export function silenceText(since: number, now: number, isUpdating: boolean): string {
  if (now - since >= LONG_SILENCE_MS) return `${TITLES.long} ${AT_COMPUTER} ${CONTINUES}`;
  return `${isUpdating ? TITLES.restarting : TITLES.unknown} ${CONTINUES}`;
}
