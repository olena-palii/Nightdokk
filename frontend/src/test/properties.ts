import fc from 'fast-check';
import { env } from 'node:process';

const RUNS: Partial<Record<string, number>> = { quick: 10, normal: 100, deep: 5000 };

const profile = env.PROPERTY_PROFILE ?? 'normal';
const numRuns = RUNS[profile];
if (numRuns === undefined) throw new Error(`Unknown PROPERTY_PROFILE: ${profile}`);
fc.configureGlobal({ numRuns });
