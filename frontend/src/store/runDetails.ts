import type { RunDetail, RunStep } from '@/domain/runDetails';

export type RunDetailsLoad =
  | { phase: 'loading' }
  | { phase: 'missing' }
  | { phase: 'failed'; message: string }
  | { phase: 'found'; run: RunDetail; steps: readonly RunStep[]; offline: boolean };

export interface RunDetailsStore {
  load: RunDetailsLoad;
  approve: (runId: string, sessionId: string) => Promise<void>;
  answer: (sessionId: string, question: number, text: string) => Promise<void>;
}
