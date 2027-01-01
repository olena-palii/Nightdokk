import { api } from '@/api/client';
import type { AskingSession } from '@/domain/waitingItems';
import { useLiveData } from './useLiveData';

type ApiRun = Awaited<ReturnType<typeof api.askingSessionRuns>>[number];

function asking(run: ApiRun): AskingSession[] {
  if (run.kind !== 'session' || run.question === null || run.archiving || run.archived_at !== null) return [];
  return [{ id: run.id, title: run.title, question: run.question }];
}

const loadAsking = async (signal: AbortSignal) => (await api.askingSessionRuns(signal)).flatMap(asking);

export function useApiAskingSessions(): readonly AskingSession[] | null {
  const { data, problem } = useLiveData(loadAsking);
  return problem === null ? data : null;
}
