import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';

const PAUSE_MS = 20;

function signalGroup(leader, signal) {
  try {
    return process.kill(-leader, signal);
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    if (error.code === 'EPERM') return true;
    throw error;
  }
}

export async function endGroup(leader, waitMs) {
  for (const signal of ['SIGTERM', 'SIGKILL']) {
    if (!signalGroup(leader, signal)) return true;
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      await delay(PAUSE_MS);
      if (!signalGroup(leader, 0)) return true;
    }
  }
  return false;
}
