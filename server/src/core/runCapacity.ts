import type { OrchestratorRunState } from './run.ts';
import type { SessionState } from './stateMachine.ts';

export type RunLoad = readonly [run: OrchestratorRunState, step: SessionState | null];

export const holdsPlace = ([run, step]: RunLoad): boolean => run === 'running' && step !== 'waiting_input' && step !== 'completed';

export const freePlaces = (capacity: number, loads: readonly RunLoad[]): number => capacity - loads.filter(holdsPlace).length;
