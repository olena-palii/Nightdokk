import type { OpenQuestion } from '@/domain/orchestratorRuns';

export const questionPlace = ({ session_id, id }: Pick<OpenQuestion, 'session_id' | 'id'>) => `${session_id}/${String(id)}`;
