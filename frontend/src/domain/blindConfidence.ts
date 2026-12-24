export type Confidence = 'clear' | 'likely' | 'unsure';

export const CONFIDENCE_LABELS: Record<Confidence, string> = {
  clear: 'Clear win',
  likely: 'Likely better',
  unsure: 'Too close to call',
};

const CLEAR_MAX_CHANCE = 0.05;
const LIKELY_MAX_CHANCE = 0.2;

export function confidenceOf(chance: number): Confidence {
  if (chance <= CLEAR_MAX_CHANCE) return 'clear';
  return chance <= LIKELY_MAX_CHANCE ? 'likely' : 'unsure';
}

function binomial(n: number, k: number): number {
  let result = 1;
  for (let i = 1; i <= k; i += 1) result = (result * (n - k + i)) / i;
  return result;
}

export function chanceOfLuck(wins: number, rounds: number, versions: number): number {
  const p = 1 / versions;
  let tail = 0;
  for (let k = wins; k <= rounds; k += 1) tail += binomial(rounds, k) * p ** k * (1 - p) ** (rounds - k);
  return Math.min(1, versions * tail);
}

export function roundsForClearSweep(versions: number): number {
  let rounds = 1;
  while (confidenceOf(chanceOfLuck(rounds, rounds, versions)) !== 'clear') rounds += 1;
  return rounds;
}

export function oddsText(chance: number): string {
  if (chance >= 0.5) return 'more often than not';
  return `about 1 time in ${String(Math.round(1 / chance))}`;
}
