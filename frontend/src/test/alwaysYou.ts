import { PROJECT_SETUPS } from '@/mocks/projectSetups';

export const ALWAYS_YOU = Object.fromEntries(
  Object.entries(PROJECT_SETUPS).map(([id, setup]) => [id, { ...setup, decides: 'you' as const }]),
);
