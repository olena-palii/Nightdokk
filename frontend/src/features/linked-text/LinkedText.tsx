import { splitReferences } from '@/domain/references';
import type { PrototypeRoute } from '@/domain/route';
import { agents, skills } from '@/features/definition-texts/definitions';
import { useBoardsStore } from '@/store/boards';
import { useDesignsStore } from '@/store/designs';
import { useRunsStore } from '@/store/runs';
import { RecordLink } from './RecordLink';

export type RouteOf = (reference: string) => PrototypeRoute | null;

export function useReference(): RouteOf {
  const { tasks, stories } = useBoardsStore();
  const { runs, agentSessions } = useRunsStore();
  const { designs } = useDesignsStore();
  return (reference) => {
    if ([...runs, ...agentSessions].some((run) => run.id === reference)) return { page: 'run', runId: reference, tab: null };
    if (designs.some((design) => design.id === reference)) return { page: 'designs', designId: reference };
    if (Object.hasOwn(skills, reference) || Object.hasOwn(agents, reference)) return { page: 'library', name: reference };
    const task = tasks.find((item) => item.key === reference);
    if (task) return { page: 'boards', boardId: task.boardId, taskId: task.id };
    const story = stories.find((item) => item.key === reference);
    return story ? { page: 'task', taskId: story.id } : null;
  };
}

export function LinkedText({ children, routeOf }: { children: string; routeOf?: RouteOf }) {
  const known = useReference();
  return splitReferences(children).map(({ text, reference }, index) => {
    const route = reference ? (routeOf?.(text) ?? known(text)) : null;
    return route ? (
      <RecordLink key={index} to={route}>
        {text}
      </RecordLink>
    ) : (
      text
    );
  });
}
